import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { audited, type Actor } from "@/domain/audit";
import { jsonWithoutSimulationWording, SIMULATION_WORDING, withoutSimulationWording } from "@/editorial/public-wording";

/**
 * Remove simulation wording from everything the public site shows (the
 * administrator's request of December 28, 2026): published articles,
 * storylines and their chapters, and race reasons. A published article gets
 * a new published revision (the old one stays in its history); open drafts
 * are cleaned in place so publishing them later does not bring the wording
 * back; other rows are updated in place. All in one audited ChangeSet.
 */
export interface WordingSurvey {
  articles: { id: string; title: string }[];
  drafts: number;
  storylines: number;
  beats: number;
  races: number;
  cautions: number;
}

const has = (s: string | null | undefined) => !!s && SIMULATION_WORDING.test(s);
const LIKE = "%simulat%";

async function find() {
  const [docs, drafts, storylines, beats, races, cautions] = await Promise.all([
    db.$queryRaw<{ id: string }[]>`
      SELECT d.id FROM "ContentDocument" d LEFT JOIN "ContentRevision" r ON r.id = d."publishedRevisionId"
      WHERE d."publishedRevisionId" IS NOT NULL
        AND (d.title ILIKE ${LIKE} OR d.subtitle ILIKE ${LIKE} OR r.body ILIKE ${LIKE} OR r.sections::text ILIKE ${LIKE})`,
    db.$queryRaw<{ id: string }[]>`
      SELECT id FROM "ContentRevision" WHERE status IN ('DRAFT', 'PENDING_REVIEW') AND (body ILIKE ${LIKE} OR sections::text ILIKE ${LIKE})`,
    db.storyline.findMany({ where: { OR: [{ title: { contains: "simulat", mode: "insensitive" } }, { summary: { contains: "simulat", mode: "insensitive" } }] } }),
    db.storylineBeat.findMany({ where: { OR: [{ title: { contains: "simulat", mode: "insensitive" } }, { description: { contains: "simulat", mode: "insensitive" } }] } }),
    db.race.findMany({ where: { shortenedReason: { contains: "simulat", mode: "insensitive" } } }),
    db.caution.findMany({ where: { reason: { contains: "simulat", mode: "insensitive" } } }),
  ]);
  return { docs: docs.map((d) => d.id), drafts: drafts.map((d) => d.id), storylines, beats, races, cautions };
}

export async function surveyPublicWording(): Promise<WordingSurvey> {
  const f = await find();
  const titles = await db.contentDocument.findMany({ where: { id: { in: f.docs } }, select: { id: true, title: true }, orderBy: { title: "asc" } });
  return { articles: titles, drafts: f.drafts.length, storylines: f.storylines.length, beats: f.beats.length, races: f.races.length, cautions: f.cautions.length };
}

export async function removePublicSimulationWording(actor: Actor): Promise<WordingSurvey> {
  const survey = await surveyPublicWording();
  const total = survey.articles.length + survey.drafts + survey.storylines + survey.beats + survey.races + survey.cautions;
  if (!total) return survey;
  const f = await find();
  await audited(actor, "Removed simulation wording from the public site", async (tx, log) => {
    const now = new Date();
    for (const id of f.docs) {
      const doc = await tx.contentDocument.findUniqueOrThrow({ where: { id } });
      const prev = await tx.contentRevision.findUniqueOrThrow({ where: { id: doc.publishedRevisionId! } });
      let revId = prev.id;
      if (has(prev.body) || has(JSON.stringify(prev.sections))) {
        const rev = await tx.contentRevision.create({
          data: {
            documentId: id,
            body: withoutSimulationWording(prev.body),
            sections: prev.sections == null ? Prisma.DbNull : (jsonWithoutSimulationWording(prev.sections) as Prisma.InputJsonValue),
            summary: "Reworded for the public site at the administrator's request (December 28, 2026): no simulation wording",
            origin: prev.origin,
            status: "PUBLISHED",
            authorId: actor.id,
            approvedById: actor.id,
            approvedAt: now,
            checks: prev.checks ?? Prisma.DbNull,
            aiContext: prev.aiContext ?? Prisma.DbNull,
          },
        });
        await log.created("ContentRevision", rev);
        const prevAfter = await tx.contentRevision.update({ where: { id: prev.id }, data: { status: "SUPERSEDED" } });
        await log.updated("ContentRevision", prev, prevAfter);
        revId = rev.id;
      }
      const after = await tx.contentDocument.update({
        where: { id },
        data: { title: withoutSimulationWording(doc.title), subtitle: withoutSimulationWording(doc.subtitle), publishedRevisionId: revId },
      });
      await log.updated("ContentDocument", doc, after);
    }
    for (const id of f.drafts) {
      const r = await tx.contentRevision.findUniqueOrThrow({ where: { id } });
      const after = await tx.contentRevision.update({
        where: { id },
        data: { body: withoutSimulationWording(r.body), ...(r.sections == null ? {} : { sections: jsonWithoutSimulationWording(r.sections) as Prisma.InputJsonValue }) },
      });
      await log.updated("ContentRevision", r, after);
    }
    for (const s of f.storylines) {
      const after = await tx.storyline.update({ where: { id: s.id }, data: { title: withoutSimulationWording(s.title), summary: withoutSimulationWording(s.summary) } });
      await log.updated("Storyline", s, after);
    }
    for (const b of f.beats) {
      const after = await tx.storylineBeat.update({ where: { id: b.id }, data: { title: withoutSimulationWording(b.title), description: withoutSimulationWording(b.description) } });
      await log.updated("StorylineBeat", b, after);
    }
    for (const r of f.races) {
      const after = await tx.race.update({ where: { id: r.id }, data: { shortenedReason: withoutSimulationWording(r.shortenedReason) } });
      await log.updated("Race", r, after);
    }
    for (const c of f.cautions) {
      const after = await tx.caution.update({ where: { id: c.id }, data: { reason: withoutSimulationWording(c.reason) } });
      await log.updated("Caution", c, after);
    }
  }, { reason: "\"Saying simulated removes peoples suspense of reality.\" The public site tells the universe's history as history; the admin side still speaks of simulations.", long: true });
  return survey;
}
