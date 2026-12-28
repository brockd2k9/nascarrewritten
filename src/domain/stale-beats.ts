import { db } from "@/lib/db";
import { audited, type Actor } from "@/domain/audit";
import { withoutSimulationWording } from "@/editorial/public-wording";
import { refreshStorylineArticleSafely } from "./storyline-news";

/**
 * Storyline chapters whose results are gone (the administrator's request of
 * December 28, 2026, after the 1987 chapters appeared three times). A chapter
 * proposed by a simulation and approved records that run's results. When the
 * run is cleared from the archive, or a later approved run replaces its
 * results, the chapter describes races that no longer happened that way and
 * is removed; the storyline's article is rewritten. Chapters written by hand,
 * or from a run whose results stand, are never touched.
 */

/** Marks a run that clearSimulatedSeason took out of the archive (its review note). */
export const CLEARED_NOTE = "Cleared from the archive:";

type Run = { id: string; type: "RACE" | "SEASON"; status: string; raceId: string | null; seasonId: string | null; appliedAt: Date | null; reviewNote: string | null };

const norm = (s: string | null | undefined) => withoutSimulationWording(s ?? "").replace(/\s+/g, " ").trim();
const key = (storylineId: string, year: number, title: string, description: string | null | undefined) => `${storylineId}|${year}|${norm(title)}|${norm(description)}`;

/** Why a run's results no longer stand, or null when they do. */
export function runGone(run: Run, runs: Run[], seasonOfRace: Map<string, string>): string | null {
  if (run.reviewNote?.includes(CLEARED_NOTE)) return "its simulation was cleared from the archive";
  if (!run.appliedAt) return null;
  const season = run.seasonId ?? (run.raceId ? seasonOfRace.get(run.raceId) : undefined);
  const later = runs.find(
    (o) =>
      o.id !== run.id &&
      o.appliedAt &&
      o.appliedAt > run.appliedAt! &&
      !o.reviewNote?.includes(CLEARED_NOTE) &&
      // A later season run replaces every race of the season; a later race run, that race.
      ((o.type === "SEASON" && season && (o.seasonId ?? null) === season) || (o.type === "RACE" && run.type === "RACE" && o.raceId && o.raceId === run.raceId)),
  );
  return later ? "a later simulation replaced its results" : null;
}

export interface StaleBeat {
  id: string;
  storylineId: string;
  storyline: string;
  year: number;
  title: string;
  why: string;
}

export async function findStaleBeats(): Promise<StaleBeat[]> {
  const proposals = await db.consequenceProposal.findMany({ where: { kind: "STORYLINE_BEAT", status: "APPROVED", runId: { not: null } }, select: { runId: true, payload: true } });
  if (!proposals.length) return [];
  const runs = (await db.simulationRun.findMany({
    where: { appliedAt: { not: null } },
    select: { id: true, type: true, status: true, raceId: true, seasonId: true, appliedAt: true, reviewNote: true },
  })) as Run[];
  const cleared = (await db.simulationRun.findMany({ where: { id: { in: proposals.map((p) => p.runId!) } }, select: { id: true, type: true, status: true, raceId: true, seasonId: true, appliedAt: true, reviewNote: true } })) as Run[];
  const byId = new Map([...runs, ...cleared].map((r) => [r.id, r]));
  const raceIds = [...byId.values()].map((r) => r.raceId).filter((x): x is string => !!x);
  const seasonOfRace = new Map((await db.race.findMany({ where: { id: { in: raceIds } }, select: { id: true, seasonId: true } })).map((r) => [r.id, r.seasonId]));
  // How many chapters each gone run's approved proposals account for, by their text.
  const gone = new Map<string, { count: number; why: string }>();
  const standing = new Map<string, number>();
  for (const p of proposals) {
    const d = p.payload as { storylineId?: string; year?: number; title?: string; description?: string | null } | null;
    if (!d?.storylineId || d.year == null || !d.title) continue;
    const run = byId.get(p.runId!);
    const k = key(d.storylineId, d.year, d.title, d.description);
    const why = run ? runGone(run, runs, seasonOfRace) : null;
    if (why) gone.set(k, { count: (gone.get(k)?.count ?? 0) + 1, why });
    else standing.set(k, (standing.get(k) ?? 0) + 1);
  }
  if (!gone.size) return [];
  const beats = await db.storylineBeat.findMany({ include: { storyline: { select: { title: true } } }, orderBy: [{ createdAt: "asc" }] });
  const out: StaleBeat[] = [];
  const seen = new Map<string, number>();
  for (const b of beats) {
    const k = key(b.storylineId, b.year, b.title, b.description);
    const g = gone.get(k);
    if (!g) continue;
    // The same text from a run that still stands keeps that many chapters (the newest ones).
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    const total = beats.filter((x) => key(x.storylineId, x.year, x.title, x.description) === k).length;
    const removable = Math.min(g.count, total - (standing.get(k) ?? 0));
    if (n <= removable) out.push({ id: b.id, storylineId: b.storylineId, storyline: b.storyline.title, year: b.year, title: b.title, why: g.why });
  }
  return out;
}

/** Remove the stale chapters in one audited change set, then rewrite their storylines' articles. */
export async function removeStaleBeats(actor: Actor): Promise<StaleBeat[]> {
  const stale = await findStaleBeats();
  if (!stale.length) return stale;
  await audited(actor, `Removed ${stale.length} storyline chapters whose results were cleared or replaced`, async (tx, log) => {
    for (const s of stale) {
      const b = await tx.storylineBeat.findUnique({ where: { id: s.id } });
      if (!b) continue;
      await tx.storylineBeat.delete({ where: { id: b.id } });
      await log.deleted("StorylineBeat", b);
    }
  }, { reason: "The chapters described simulation results that were later cleared from the archive or replaced by a later approved simulation, so the same season appeared more than once." });
  for (const id of new Set(stale.map((s) => s.storylineId))) await refreshStorylineArticleSafely(actor, id);
  return stale;
}
