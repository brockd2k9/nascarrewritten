import { db } from "@/lib/db";
import { audited, type Actor } from "@/domain/audit";
import { withoutSimulationWording } from "@/editorial/public-wording";
import { refreshStorylineArticleSafely } from "./storyline-news";
import { nonPremierSeriesOf, racesOf, seriesSeasonTitle } from "./beat-series";

export { racesOf };

/**
 * Storyline chapters whose results are gone (the administrator's request of
 * December 28, 2026, after the 1987 chapters appeared three times). A chapter
 * proposed by a simulation and approved records that run's results. When the
 * run is cleared from the archive, or a later approved run replaces its
 * results, the chapter describes races that no longer happened that way and
 * is removed; the storyline's article is rewritten. A run's results are
 * replaced when every archive race it was entered on was entered again by a
 * later run (season runs record their races, not always their season).
 * Chapters written by hand, or from a run whose results stand, are never
 * removed. A Grand National season's chapter, titled like the Cup chapter of
 * the same year, is retitled for its series.
 */

/** Marks a run that clearSimulatedSeason took out of the archive (its review note). */
export const CLEARED_NOTE = "Cleared from the archive:";

type Run = { id: string; type: "RACE" | "SEASON"; raceId: string | null; seasonId: string | null; appliedAt: Date | null; reviewNote: string | null; inputSnapshot: unknown; report?: unknown };

const norm = (s: string | null | undefined) => withoutSimulationWording(s ?? "").replace(/\s+/g, " ").trim();

const cleared = (r: Pick<Run, "reviewNote">) => !!r.reviewNote?.includes(CLEARED_NOTE);

/** Each race of a run with the driver it had winning: [archive race id, winner]. */
export function winnersOf(run: Pick<Run, "inputSnapshot" | "report">): [string, string][] {
  const snap = run.inputSnapshot as { races?: { config?: { key?: string; archiveRaceId?: string | null } }[] } | null;
  const report = run.report as { races?: { key?: string; results?: { personId?: string | null; finishPosition?: number | null }[] }[] } | null;
  const archive = new Map((snap?.races ?? []).map((r) => [r.config?.key, r.config?.archiveRaceId]));
  const out: [string, string][] = [];
  for (const r of report?.races ?? []) {
    const raceId = archive.get(r.key);
    const winner = r.results?.find((c) => c.finishPosition === 1)?.personId;
    if (raceId && winner) out.push([raceId, winner]);
  }
  return out;
}

/** The winner on file in the archive for each race. */
export type ArchiveWinners = Map<string, string | null>;

/**
 * Why a run's results no longer stand, or null when they do. The archive
 * decides: a run stands while most of its races still have the winners it
 * had. A run that was cleared, replaced by a later run, never entered, or
 * whose races were rebuilt since no longer matches. A run with no report to
 * compare falls back to the races it covered: every one entered again by a
 * later run that stands.
 */
export function runGone(run: Run, runs: Run[], archive: ArchiveWinners = new Map()): string | null {
  if (cleared(run)) return "its simulation was cleared from the archive";
  const winners = winnersOf(run);
  if (winners.length) {
    const same = winners.filter(([raceId, w]) => archive.get(raceId) === w).length;
    if (same * 2 > winners.length) return null;
    return winners.some(([raceId]) => archive.get(raceId)) ? "the archive holds another simulation's results for its races" : "its results are no longer in the archive";
  }
  const mine = racesOf(run);
  if (!mine.length) return null;
  if (!run.appliedAt) {
    const entered = new Set(runs.filter((o) => o.id !== run.id && o.appliedAt && !cleared(o)).flatMap((o) => racesOf(o)));
    return mine.every((id) => entered.has(id)) ? "another simulation's results were entered instead" : null;
  }
  const later = new Set(runs.filter((o) => o.id !== run.id && o.appliedAt && o.appliedAt > run.appliedAt! && !cleared(o)).flatMap((o) => racesOf(o)));
  return mine.every((id) => later.has(id)) ? "a later simulation replaced its results" : null;
}

/** The archive's winners of every race the runs were entered on. */
async function archiveWinners(runs: Run[]): Promise<ArchiveWinners> {
  const ids = [...new Set(runs.flatMap((r) => winnersOf(r).map(([id]) => id)))];
  const out: ArchiveWinners = new Map(ids.map((id) => [id, null]));
  for (let i = 0; i < ids.length; i += 2000) {
    const rows = await db.raceEntry.findMany({ where: { raceId: { in: ids.slice(i, i + 2000) }, finishPosition: 1 }, select: { raceId: true, driverId: true } });
    for (const r of rows) out.set(r.raceId, r.driverId);
  }
  return out;
}

export interface StaleBeat {
  id: string;
  storylineId: string;
  storyline: string;
  year: number;
  title: string;
  why: string;
}

type Payload = { storylineId?: string; year?: number; title?: string; description?: string | null } | null;

type Pair = { beat: { id: string; storylineId: string; year: number; title: string; storyline: { title: string } }; runId: string; why: string | null };

/** Each approved chapter proposal from a run, paired with the chapter its approval made. */
async function pairChapters(): Promise<{ pairs: Pair[]; runs: Run[] }> {
  const proposals = await db.consequenceProposal.findMany({
    where: { kind: "STORYLINE_BEAT", status: "APPROVED", runId: { not: null } },
    select: { runId: true, payload: true, decidedAt: true, createdAt: true },
  });
  if (!proposals.length) return { pairs: [], runs: [] };
  const runs = (await db.simulationRun.findMany({
    where: { OR: [{ appliedAt: { not: null } }, { id: { in: proposals.map((p) => p.runId!) } }] },
    select: { id: true, type: true, raceId: true, seasonId: true, appliedAt: true, reviewNote: true, inputSnapshot: true, report: true },
  })) as Run[];
  const byId = new Map(runs.map((r) => [r.id, r]));
  const archive = await archiveWinners(runs);
  // Paired by storyline, year and title (a series label aside), the same
  // description first, then in the order they were approved.
  const group = (storylineId: string, year: number, title: string) => `${storylineId}|${year}|${norm(title).replace(/: the (\d{4}) .+ season$/, ": the $1 season")}`;
  const props = new Map<string, { description: string; at: number; runId: string; why: string | null }[]>();
  for (const p of proposals) {
    const d = p.payload as Payload;
    if (!d?.storylineId || d.year == null || !d.title) continue;
    const run = byId.get(p.runId!);
    const k = group(d.storylineId, d.year, d.title);
    props.set(k, [...(props.get(k) ?? []), { description: norm(d.description), at: (p.decidedAt ?? p.createdAt).getTime(), runId: p.runId!, why: run ? runGone(run, runs, archive) : null }]);
  }
  const beats = await db.storylineBeat.findMany({ include: { storyline: { select: { title: true } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const byGroup = new Map<string, typeof beats>();
  for (const b of beats) {
    const k = group(b.storylineId, b.year, b.title);
    if (props.has(k)) byGroup.set(k, [...(byGroup.get(k) ?? []), b]);
  }
  const pairs: Pair[] = [];
  for (const [k, list] of byGroup) {
    const open = [...props.get(k)!].sort((a, b) => a.at - b.at);
    const unpaired: typeof list = [];
    for (const b of list) {
      const i = open.findIndex((p) => p.description === norm(b.description));
      if (i >= 0) {
        const p = open.splice(i, 1)[0]!;
        pairs.push({ beat: b, runId: p.runId, why: p.why });
      } else unpaired.push(b);
    }
    for (const b of unpaired) {
      const p = open.shift();
      if (p) pairs.push({ beat: b, runId: p.runId, why: p.why });
    }
  }
  return { pairs, runs };
}

export async function findStaleBeats(): Promise<StaleBeat[]> {
  const { pairs } = await pairChapters();
  return pairs.filter((p) => p.why).map(({ beat: b, why }) => ({ id: b.id, storylineId: b.storylineId, storyline: b.storyline.title, year: b.year, title: b.title, why: why! }));
}

export interface SeriesTitle {
  id: string;
  storylineId: string;
  from: string;
  to: string;
}

/** Chapters of a non-premier season, still titled like the Cup chapter of the same year. */
export async function findSeriesTitles(): Promise<SeriesTitle[]> {
  const { pairs, runs } = await pairChapters();
  const byId = new Map(runs.map((r) => [r.id, r]));
  const out: SeriesTitle[] = [];
  const seriesOf = new Map<string, string | null>();
  for (const { beat, runId, why } of pairs) {
    if (why || !beat.title.endsWith(`: the ${beat.year} season`)) continue;
    const run = byId.get(runId);
    if (!run) continue;
    if (!seriesOf.has(runId)) seriesOf.set(runId, await nonPremierSeriesOf(racesOf(run)));
    const to = seriesSeasonTitle(beat.title, beat.year, seriesOf.get(runId)!);
    if (to !== beat.title) out.push({ id: beat.id, storylineId: beat.storylineId, from: beat.title, to });
  }
  return out;
}

/**
 * Remove the stale chapters and retitle the Grand National ones, in one
 * audited change set each, then rewrite the storylines' articles.
 */
export async function removeStaleBeats(actor: Actor): Promise<{ removed: StaleBeat[]; retitled: SeriesTitle[] }> {
  const removed = await findStaleBeats();
  if (removed.length)
    await audited(actor, `Removed ${removed.length} storyline chapters whose results were cleared or replaced`, async (tx, log) => {
      for (const s of removed) {
        const b = await tx.storylineBeat.findUnique({ where: { id: s.id } });
        if (!b) continue;
        await tx.storylineBeat.delete({ where: { id: b.id } });
        await log.deleted("StorylineBeat", b);
      }
    }, { reason: "The chapters described simulation results that were later cleared from the archive or replaced by another simulation, so the same season appeared more than once." });
  const retitled = await findSeriesTitles();
  if (retitled.length)
    await audited(actor, `Titled ${retitled.length} Grand National storyline chapters for their series`, async (tx, log) => {
      for (const r of retitled) {
        const b = await tx.storylineBeat.findUnique({ where: { id: r.id } });
        if (!b || b.title !== r.from) continue;
        const after = await tx.storylineBeat.update({ where: { id: b.id }, data: { title: r.to } });
        await log.updated("StorylineBeat", b, after);
      }
    }, { reason: "A Grand National season's chapter had the same title as the Cup chapter of that year and read as a duplicate." });
  for (const id of new Set([...removed, ...retitled].map((s) => s.storylineId))) await refreshStorylineArticleSafely(actor, id);
  return { removed, retitled };
}
