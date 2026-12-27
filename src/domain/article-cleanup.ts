import type { PrismaClient } from "@/generated/prisma/client";
import { db, type Tx } from "@/lib/db";
import { audited, type Actor } from "./audit";
import { DomainError } from "@/lib/validation/form";

/**
 * Deleting the articles of a span of years, with a full backup first.
 *
 * Only ContentDocument rows of kind ARTICLE are touched. Bios, histories,
 * recaps, season summaries, results, research, canon, change sets, statistics
 * and media assets are never deleted. Deleting an article removes what hangs
 * off it alone (its revisions, relations, media links, review flags, feature
 * slots and storyline links) and unlinks timeline events and storyline beats.
 * All of that is in the backup, from which the article can be restored.
 *
 * An article's year is its in-universe dateline (that is how the news archive
 * files it). With no dateline, the year of the season or race it is attached
 * to. Anything else, or a dateline that disagrees with its season or race,
 * is ambiguous: reported, never deleted.
 */

export interface ArticleFacts {
  id: string;
  title: string;
  slug: string | null;
  inUniverseDate: Date | null;
  seasonYear: number | null;
  raceYear: number | null;
}

export type Verdict = { action: "DELETE"; year: number; basis: string } | { action: "KEEP" } | { action: "AMBIGUOUS"; reason: string };

/** Pure: decide one article against the span [from, to]. */
export function judgeArticle(a: ArticleFacts, from: number, to: number): Verdict {
  const inSpan = (y: number | null) => y != null && y >= from && y <= to;
  const dated = a.inUniverseDate ? a.inUniverseDate.getUTCFullYear() : null;
  const linked = [a.seasonYear, a.raceYear].filter((y): y is number => y != null);
  if (dated != null) {
    const conflict = linked.find((y) => inSpan(y) !== inSpan(dated));
    if (conflict != null) return { action: "AMBIGUOUS", reason: `dated ${dated} but attached to the ${conflict} ${a.raceYear === conflict ? "race" : "season"}` };
    return inSpan(dated) ? { action: "DELETE", year: dated, basis: "in-universe dateline" } : { action: "KEEP" };
  }
  if (!linked.length) return { action: "AMBIGUOUS", reason: "no dateline and no season or race to date it by" };
  if (linked.some(inSpan) && !linked.every(inSpan)) return { action: "AMBIGUOUS", reason: `attached to ${linked.join(" and ")}` };
  return inSpan(linked[0]!) ? { action: "DELETE", year: linked[0]!, basis: a.seasonYear != null ? "attached season" : "attached race" } : { action: "KEEP" };
}

export async function surveyArticles(client: PrismaClient | Tx, from: number, to: number) {
  const docs = await client.contentDocument.findMany({
    where: { kind: "ARTICLE" },
    select: { id: true, title: true, slug: true, inUniverseDate: true, publishedRevisionId: true, season: { select: { year: true } }, race: { select: { season: { select: { year: true } } } } },
    orderBy: [{ inUniverseDate: "asc" }, { title: "asc" }],
  });
  const out = { toDelete: [] as (ArticleFacts & { year: number; basis: string; published: boolean })[], ambiguous: [] as (ArticleFacts & { reason: string })[], kept: 0 };
  for (const d of docs) {
    const facts: ArticleFacts = { id: d.id, title: d.title, slug: d.slug, inUniverseDate: d.inUniverseDate, seasonYear: d.season?.year ?? null, raceYear: d.race?.season.year ?? null };
    const v = judgeArticle(facts, from, to);
    if (v.action === "DELETE") out.toDelete.push({ ...facts, year: v.year, basis: v.basis, published: !!d.publishedRevisionId });
    else if (v.action === "AMBIGUOUS") out.ambiguous.push({ ...facts, reason: v.reason });
    else out.kept++;
  }
  return out;
}

const BACKUP_INCLUDE = {
  revisions: true,
  relations: true,
  mediaLinks: true,
  reviewFlags: true,
  featureSlots: true,
  storylineLinks: true,
  timelineEvents: { select: { id: true } },
  storylineBeats: { select: { id: true } },
} as const;

/** Back up, then delete, every article of the span; returns the batch id. Ambiguous articles are left. */
export async function deleteArticlesInYears(actor: Actor, from: number, to: number, opts: { summary?: string; reason?: string } = {}) {
  const batch = `articles-${from}-${to}-${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}`;
  return audited(
    actor,
    opts.summary ?? `Deleted the ${from}–${to} articles (backed up)`,
    async (tx, log) => {
      const survey = await surveyArticles(tx, from, to);
      const deleted: { id: string; title: string; year: number }[] = [];
      for (const a of survey.toDelete) {
        const doc = await tx.contentDocument.findUniqueOrThrow({ where: { id: a.id }, include: BACKUP_INCLUDE });
        const backup = await tx.contentBackup.create({
          data: { documentId: doc.id, kind: doc.kind, title: doc.title, slug: doc.slug, batch, snapshot: JSON.parse(JSON.stringify(doc)), deletedById: actor.id },
        });
        await log.created("ContentBackup", backup);
        await tx.contentDocument.delete({ where: { id: doc.id } });
        await log.deleted("ContentDocument", doc);
        deleted.push({ id: doc.id, title: doc.title, year: a.year });
      }
      const left = await surveyArticles(tx, from, to);
      if (left.toDelete.length) throw new Error(`${left.toDelete.length} articles of ${from}–${to} remain after deletion`);
      return { batch, deleted, ambiguous: survey.ambiguous };
    },
    { reason: opts.reason ?? `Delete all ${from}–${to} articles, requested by the administrator; each is backed up first (batch ${batch}).`, rebuildStats: async () => false },
  );
}

type Snapshot = Record<string, unknown> & {
  id: string;
  publishedRevisionId: string | null;
  revisions: Record<string, unknown>[];
  relations: Record<string, unknown>[];
  mediaLinks: Record<string, unknown>[];
  reviewFlags: Record<string, unknown>[];
  featureSlots: Record<string, unknown>[];
  storylineLinks: Record<string, unknown>[];
  timelineEvents: { id: string }[];
  storylineBeats: { id: string }[];
};

/** Restore every not-yet-restored article of a backup batch, as it was. */
export async function restoreArticleBatch(actor: Actor, batch: string) {
  const backups = await db.contentBackup.findMany({ where: { batch, restoredAt: null } });
  if (!backups.length) throw new DomainError("Nothing to restore in that batch.");
  return audited(actor, `Restored ${backups.length} articles from backup ${batch}`, async (tx, log) => {
    for (const b of backups) {
      const s = b.snapshot as unknown as Snapshot;
      if (await tx.contentDocument.findUnique({ where: { id: s.id } })) continue;
      const { revisions, relations, mediaLinks, reviewFlags, featureSlots, storylineLinks, timelineEvents, storylineBeats, publishedRevisionId, ...doc } = s;
      const created = await tx.contentDocument.create({ data: doc as never });
      await log.created("ContentDocument", created);
      for (const r of revisions) await tx.contentRevision.create({ data: r as never });
      if (publishedRevisionId) await tx.contentDocument.update({ where: { id: s.id }, data: { publishedRevisionId } });
      for (const r of relations) await tx.contentRelation.create({ data: r as never });
      for (const r of mediaLinks) if (await tx.mediaAsset.findUnique({ where: { id: String(r.mediaId) } })) await tx.mediaLink.create({ data: r as never });
      for (const r of reviewFlags) await tx.contentReviewFlag.create({ data: r as never });
      for (const r of featureSlots) await tx.featureSlot.create({ data: r as never });
      for (const r of storylineLinks) await tx.storylineLink.create({ data: r as never });
      await tx.timelineEvent.updateMany({ where: { id: { in: timelineEvents.map((t) => t.id) }, documentId: null }, data: { documentId: s.id } });
      await tx.storylineBeat.updateMany({ where: { id: { in: storylineBeats.map((t) => t.id) }, documentId: null }, data: { documentId: s.id } });
      const after = await tx.contentBackup.update({ where: { id: b.id }, data: { restoredAt: new Date() } });
      await log.updated("ContentBackup", b, after);
    }
  }, { reason: `Restore of backup batch ${batch}`, rebuildStats: async () => false });
}
