import "server-only";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { analyzeDocument, checksJson } from "@/editorial/analyze";
import type { RelationInput } from "@/editorial/sim-news";
import { storylineArticle } from "@/editorial/storyline-news";
import { audited, type Actor } from "./audit";
import { docInput, writeDocument } from "./sim-news";

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** The published article for a storyline, if any (found by its article key). */
async function articleOf(storylineId: string) {
  const rev = await db.contentRevision.findFirst({ where: { aiContext: { path: ["articleKey"], equals: `storyline:${storylineId}` } }, orderBy: { createdAt: "desc" }, select: { documentId: true } });
  return rev ? db.contentDocument.findUnique({ where: { id: rev.documentId } }) : null;
}

/**
 * Bring a storyline's news article in line with the storyline: an approved
 * one is written (or rewritten, with its beats so far) and published when it
 * passes the fact check, else kept as a draft; one that is not approved (or
 * is gone) has its article taken off the site. Each change is its own
 * ChangeSet. Returns what happened.
 */
export async function refreshStorylineArticle(actor: Actor, storylineId: string): Promise<"published" | "draft" | "unpublished" | "none"> {
  const st = await db.storyline.findUnique({
    where: { id: storylineId },
    include: {
      links: true,
      beats: { orderBy: [{ year: "asc" }, { sortOrder: "asc" }], include: { race: { select: { name: true, date: true, datePrecision: true, track: { select: { name: true } } } } } },
    },
  });
  if (!st || st.decision !== "APPROVED") return unpublishStorylineArticle(actor, storylineId);

  const relations: RelationInput[] = [];
  const seen = new Set<string>();
  const add = (r: RelationInput) => {
    const k = JSON.stringify(r);
    if (!seen.has(k)) seen.add(k), relations.push(r);
  };
  for (const l of st.links) {
    for (const f of ["personId", "teamId", "trackId", "manufacturerId", "raceId", "seasonId"] as const) if (l[f]) add({ [f]: l[f] });
  }
  for (const b of st.beats) if (b.raceId) add({ raceId: b.raceId });

  // Dated by the latest beat: its race, or else the end of that season.
  const last = st.beats.at(-1);
  let date: string | null = last?.race?.date && last.race.datePrecision === "DAY" ? isoDay(last.race.date) : null;
  if (!date && last) {
    const r = await db.race.findFirst({ where: { season: { year: last.year, series: { isPremier: true } }, date: { not: null } }, orderBy: { date: "desc" }, select: { date: true } });
    date = r?.date ? isoDay(r.date) : null;
  }

  const d = storylineArticle({
    id: st.id,
    kind: st.kind,
    title: st.title,
    summary: st.summary,
    startYear: st.startYear,
    endYear: st.endYear,
    beats: st.beats.map((b) => ({
      year: b.year,
      title: b.title,
      description: b.description,
      trackName: b.race?.track.name ?? null,
      raceText: b.race ? `${b.race.name === b.race.track.name ? b.race.track.name : `${b.race.name} at ${b.race.track.name}`}${b.race.date ? `, ${formatPartialDate(b.race.date, b.race.datePrecision)}` : ""}` : null,
    })),
    relations,
    date,
    slugHint: `storyline-${st.title}`,
  });
  if (!d) return unpublishStorylineArticle(actor, storylineId);
  const a = await analyzeDocument(db, docInput(d));
  const ok = !a.check.issues.some((i) => i.level === "error");
  await writeDocument(actor, { storylineId: st.id }, d, ok, checksJson(a.check), a.snapshot);
  return ok ? "published" : "draft";
}

async function unpublishStorylineArticle(actor: Actor, storylineId: string): Promise<"unpublished" | "none"> {
  const doc = await articleOf(storylineId);
  if (!doc?.publishedRevisionId) return "none";
  await audited(actor, `Unpublished the article of a storyline that is no longer approved: ${doc.title}`, async (tx, log) => {
    const before = await tx.contentDocument.findUniqueOrThrow({ where: { id: doc.id } });
    if (!before.publishedRevisionId) return;
    const rev = await tx.contentRevision.findUniqueOrThrow({ where: { id: before.publishedRevisionId } });
    const after = await tx.contentDocument.update({ where: { id: doc.id }, data: { publishedRevisionId: null } });
    const revAfter = await tx.contentRevision.update({ where: { id: rev.id }, data: { status: "SUPERSEDED" } });
    await log.updated("ContentDocument", before, after);
    await log.updated("ContentRevision", rev, revAfter);
  });
  return "unpublished";
}

/** As refreshStorylineArticle, but never fails the storyline change that called it. */
export async function refreshStorylineArticleSafely(actor: Actor, storylineId: string | null | undefined) {
  if (!storylineId) return null;
  try {
    return await refreshStorylineArticle(actor, storylineId);
  } catch (e) {
    console.error("Storyline article", storylineId, e);
    return null;
  }
}
