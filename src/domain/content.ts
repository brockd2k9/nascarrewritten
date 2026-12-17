import "server-only";
import type { z } from "zod";
import type { ContentKind } from "@/generated/prisma/enums";
import { fromDateInput } from "@/lib/dates";
import { DomainError } from "@/lib/validation/form";
import type { contentDocumentSchema, revisionSchema } from "@/lib/validation/entities";
import { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/lib/db";
import { analyzeDocument, checksJson } from "@/editorial/analyze";
import { cleanSections, composeBody } from "@/editorial/sections";
import { loadDocInput, toDocInput } from "@/editorial/stale";
import { audited, type Actor } from "./audit";
import { resolveSlug } from "./crud";

/** Which entity each kind of document is attached to. */
export const CONTENT_TARGET: Record<ContentKind, "raceId" | "seasonId" | "personId" | "teamId" | "trackId" | "manufacturerId" | null> = {
  RACE_RECAP: "raceId",
  SEASON_SUMMARY: "seasonId",
  BIOGRAPHY: "personId",
  TEAM_HISTORY: "teamId",
  TRACK_HISTORY: "trackId",
  MANUFACTURER_HISTORY: "manufacturerId",
  ARTICLE: null,
};

export async function createDocument(actor: Actor, input: z.infer<typeof contentDocumentSchema>) {
  const targetField = CONTENT_TARGET[input.kind];
  if (targetField && !input.targetId) {
    throw new DomainError("Choose what this document is about.", { targetId: ["Required for this kind of document"] });
  }
  return audited(actor, `Created ${input.kind.toLowerCase().replace(/_/g, " ")}: ${input.title}`, async (tx, log) => {
    if (targetField) {
      const existing = await tx.contentDocument.findFirst({ where: { kind: input.kind, [targetField]: input.targetId }, select: { id: true } });
      if (existing) throw new DomainError("A document of this kind already exists for that item. Open it from the content list to edit it.");
    }
    const slug = input.kind === "ARTICLE" ? await resolveSlug(tx, "contentDocument", input.slug, input.title) : null;
    const row = await tx.contentDocument.create({
      data: {
        kind: input.kind,
        title: input.title,
        slug,
        inUniverseDate: input.inUniverseDate ? fromDateInput(input.inUniverseDate) : null,
        ...(targetField ? { [targetField]: input.targetId } : {}),
      },
    });
    await log.created("ContentDocument", row);
    return row;
  });
}

export interface DocumentMeta {
  title: string;
  slug: string | null;
  inUniverseDate: string | null;
  subtitle?: string | null;
  byline?: string | null;
  category?: string | null;
  tags?: string[];
  featured?: boolean;
}

export async function updateDocumentMeta(actor: Actor, id: string, input: DocumentMeta) {
  return audited(actor, `Updated document details: ${input.title}`, async (tx, log) => {
    const before = await tx.contentDocument.findUniqueOrThrow({ where: { id } });
    const slug = before.kind === "ARTICLE" ? await resolveSlug(tx, "contentDocument", input.slug ?? before.slug, input.title, id) : null;
    const after = await tx.contentDocument.update({
      where: { id },
      data: {
        title: input.title,
        slug,
        inUniverseDate: input.inUniverseDate ? fromDateInput(input.inUniverseDate) : null,
        ...(input.subtitle !== undefined ? { subtitle: input.subtitle } : {}),
        ...(input.byline !== undefined ? { byline: input.byline } : {}),
        ...(input.category !== undefined ? { category: (input.category || null) as never } : {}),
        ...(input.tags !== undefined ? { tags: [...new Set(input.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))] } : {}),
        ...(input.featured !== undefined ? { featured: input.featured } : {}),
      },
    });
    await log.updated("ContentDocument", before, after);
    return after;
  });
}

export type RelationInput = { personId?: string | null; teamId?: string | null; trackId?: string | null; manufacturerId?: string | null; raceId?: string | null; seasonId?: string | null };

/** Replace the records a document is linked to (drivers, races, teams, tracks, manufacturers, seasons). */
export async function setRelations(actor: Actor, documentId: string, relations: RelationInput[]) {
  return audited(actor, "Updated related records", async (tx, log) => {
    const existing = await tx.contentRelation.findMany({ where: { documentId } });
    const key = (r: RelationInput) => ["personId", "teamId", "trackId", "manufacturerId", "raceId", "seasonId"].map((k) => r[k as keyof RelationInput] ?? "").join("|");
    const want = new Map(relations.filter((r) => Object.values(r).some(Boolean)).map((r) => [key(r), r]));
    for (const e of existing) {
      if (want.has(key(e))) want.delete(key(e));
      else {
        await tx.contentRelation.delete({ where: { id: e.id } });
        await log.deleted("ContentRelation", e);
      }
    }
    for (const r of want.values()) {
      const row = await tx.contentRelation.create({ data: { documentId, ...r } });
      await log.created("ContentRelation", row);
    }
  });
}

async function resolveFlags(tx: Tx, log: Parameters<Parameters<typeof audited>[2]>[1], documentId: string, actor: Actor, resolution: string) {
  const open = await tx.contentReviewFlag.findMany({ where: { documentId, resolvedAt: null } });
  for (const f of open) {
    const after = await tx.contentReviewFlag.update({ where: { id: f.id }, data: { resolvedAt: new Date(), resolvedById: actor.id, resolution } });
    await log.updated("ContentReviewFlag", f, after);
  }
}

/**
 * An editor has read the published text against the changed facts and
 * confirms it is still correct. The text must pass the fact check now;
 * the stored facts become the new baseline.
 */
export async function markReviewed(actor: Actor, documentId: string, note: string | null) {
  return audited(actor, "Reviewed published text against changed results", async (tx, log) => {
    const doc = await tx.contentDocument.findUniqueOrThrow({ where: { id: documentId } });
    const input = await loadDocInput(tx, documentId);
    if (!input) throw new DomainError("This document is not published.");
    const analysis = await analyzeDocument(tx, input);
    if (analysis.check.errors) {
      const first = analysis.check.issues.filter((i) => i.level === "error").slice(0, 5).map((i) => `• ${i.message}`).join("\n");
      throw new DomainError(`The published text now contradicts the record. Revise it and publish the correction:\n${first}`);
    }
    const after = await tx.contentDocument.update({
      where: { id: documentId },
      data: { factSnapshot: analysis.snapshot as unknown as Prisma.InputJsonValue, factCheckedAt: new Date(), needsReview: false },
    });
    await log.updated("ContentDocument", doc, after);
    await resolveFlags(tx, log, documentId, actor, note?.trim() || "Reviewed: the text is still correct.");
  });
}

/**
 * Save the working draft. Edits go into the newest unpublished draft if there
 * is one (keeping its origin — an edited AI draft is still AI-assisted and
 * still needs approval); otherwise a new manual draft revision is started.
 */
export async function saveDraft(
  actor: Actor,
  documentId: string,
  input: z.infer<typeof revisionSchema> & { sections?: Record<string, unknown> | null },
  /** Text that came from an AI-assisted revision keeps that origin (and its approval requirement). */
  origin: "MANUAL" | "AI_ASSISTED" | "IMPORTED" = "MANUAL",
  extra: { aiContext?: Prisma.InputJsonValue } = {},
) {
  return audited(actor, "Saved draft", async (tx, log) => {
    const doc = await tx.contentDocument.findUniqueOrThrow({ where: { id: documentId }, include: { relations: true } });
    // Structured text: sections are the source, the body is composed from them.
    const sections = input.sections ? cleanSections(doc.kind, input.sections) : null;
    const body = sections ? composeBody(doc.kind, sections) : input.body;
    const checks = await checkText(tx, doc, { body, sections });
    const latest = await tx.contentRevision.findFirst({
      where: { documentId, status: { in: ["DRAFT", "PENDING_REVIEW"] } },
      orderBy: { createdAt: "desc" },
    });
    const data = {
      body,
      summary: input.summary,
      sections: sections ?? Prisma.DbNull,
      checks: checks as unknown as Prisma.InputJsonValue,
      ...(extra.aiContext !== undefined ? { aiContext: extra.aiContext } : {}),
    };
    if (latest) {
      const after = await tx.contentRevision.update({
        where: { id: latest.id },
        data: { ...data, ...(origin === "AI_ASSISTED" ? { origin } : {}) },
      });
      await log.updated("ContentRevision", latest, after);
      await tx.contentDocument.update({ where: { id: documentId }, data: { updatedAt: new Date() } });
      return after;
    }
    const row = await tx.contentRevision.create({ data: { documentId, ...data, origin, status: "DRAFT", authorId: actor.id } });
    await log.created("ContentRevision", row);
    await tx.contentDocument.update({ where: { id: documentId }, data: { updatedAt: new Date() } });
    return row;
  });
}

type DocWithRelations = Prisma.ContentDocumentGetPayload<{ include: { relations: true } }>;

/** Fact-check a text for a document (stored on the revision). */
async function checkText(tx: Tx, doc: DocWithRelations, rev: { body: string; sections: Record<string, string> | null }) {
  const a = await analyzeDocument(tx, toDocInput(doc, { body: rev.body, sections: rev.sections }));
  return checksJson(a.check);
}

/**
 * Publish a draft. The administrator's approval is recorded on the revision.
 * AI-assisted drafts additionally require an explicit review confirmation
 * (and the database refuses to mark them published without an approver).
 */
export async function publishRevision(actor: Actor, revisionId: string, opts: { confirmAiReview: boolean }) {
  return audited(actor, "Published revision", async (tx, log) => {
    const rev = await tx.contentRevision.findUniqueOrThrow({ where: { id: revisionId }, include: { document: true } });
    if (rev.status !== "DRAFT" && rev.status !== "PENDING_REVIEW") {
      throw new DomainError("Only a draft can be published.");
    }
    if (!rev.body.trim()) throw new DomainError("Cannot publish an empty draft.");
    if (rev.origin === "AI_ASSISTED" && !opts.confirmAiReview) {
      throw new DomainError("This draft was AI-assisted. Confirm that you have reviewed it against the record before publishing.", {
        confirmAiReview: ["Required for AI-assisted drafts"],
      });
    }
    const { document: doc, ...revRow } = rev;
    // Fact check against the database. Errors (contradictions, broken
    // references, impossible dates) block publication; there is no override.
    const input = await loadDocInput(tx, doc.id, rev.id);
    const analysis = await analyzeDocument(tx, input!);
    if (analysis.check.errors) {
      const first = analysis.check.issues.filter((i) => i.level === "error").slice(0, 5).map((i) => `• ${i.message}`).join("\n");
      throw new DomainError(`This text cannot be published until ${analysis.check.errors === 1 ? "this problem is" : `these ${analysis.check.errors} problems are`} fixed:\n${first}`);
    }
    if (doc.publishedRevisionId) {
      const prev = await tx.contentRevision.findUniqueOrThrow({ where: { id: doc.publishedRevisionId } });
      const prevAfter = await tx.contentRevision.update({ where: { id: prev.id }, data: { status: "SUPERSEDED" } });
      await log.updated("ContentRevision", prev, prevAfter);
    }
    const after = await tx.contentRevision.update({
      where: { id: rev.id },
      data: { status: "PUBLISHED", approvedById: actor.id, approvedAt: new Date() },
    });
    await log.updated("ContentRevision", revRow, after);
    await tx.contentRevision.update({ where: { id: rev.id }, data: { checks: checksJson(analysis.check) as unknown as Prisma.InputJsonValue } });
    const docAfter = await tx.contentDocument.update({
      where: { id: doc.id },
      data: {
        publishedRevisionId: rev.id,
        // The facts this text was published against: compared after every results change.
        factSnapshot: analysis.snapshot as unknown as Prisma.InputJsonValue,
        factCheckedAt: new Date(),
        needsReview: false,
      },
    });
    await log.updated("ContentDocument", doc, docAfter);
    await resolveFlags(tx, log, doc.id, actor, "A revised text was published.");
    return after;
  });
}

export async function unpublishDocument(actor: Actor, documentId: string) {
  return audited(actor, "Unpublished document", async (tx, log) => {
    const doc = await tx.contentDocument.findUniqueOrThrow({ where: { id: documentId } });
    if (!doc.publishedRevisionId) throw new DomainError("This document is not published.");
    const rev = await tx.contentRevision.findUniqueOrThrow({ where: { id: doc.publishedRevisionId } });
    const docAfter = await tx.contentDocument.update({ where: { id: documentId }, data: { publishedRevisionId: null } });
    const revAfter = await tx.contentRevision.update({ where: { id: rev.id }, data: { status: "SUPERSEDED" } });
    await log.updated("ContentDocument", doc, docAfter);
    await log.updated("ContentRevision", rev, revAfter);
  });
}

/** Discard an unpublished draft (kept in history as REJECTED). */
export async function discardDraft(actor: Actor, revisionId: string) {
  return audited(actor, "Discarded draft", async (tx, log) => {
    const rev = await tx.contentRevision.findUniqueOrThrow({ where: { id: revisionId } });
    if (rev.status !== "DRAFT" && rev.status !== "PENDING_REVIEW") throw new DomainError("Only a draft can be discarded.");
    const after = await tx.contentRevision.update({ where: { id: revisionId }, data: { status: "REJECTED" } });
    await log.updated("ContentRevision", rev, after);
  });
}

/** Start a new draft from an older revision's text. */
export async function restoreRevisionAsDraft(actor: Actor, revisionId: string) {
  const rev = await (await import("@/lib/db")).db.contentRevision.findUniqueOrThrow({ where: { id: revisionId } });
  return saveDraft(
    actor,
    rev.documentId,
    { body: rev.body, summary: `Restored from revision of ${rev.createdAt.toISOString().slice(0, 10)}`, sections: (rev.sections as Record<string, unknown> | null) ?? null },
    rev.origin,
  );
}

export async function deleteDocument(actor: Actor, id: string) {
  return audited(actor, "Deleted document", async (tx, log) => {
    const doc = await tx.contentDocument.findUniqueOrThrow({ where: { id }, include: { revisions: true } });
    if (doc.publishedRevisionId) throw new DomainError("Unpublish this document before deleting it.");
    const { revisions, ...row } = doc;
    for (const r of revisions) await log.deleted("ContentRevision", r);
    await tx.contentDocument.delete({ where: { id } });
    await log.deleted("ContentDocument", row);
  });
}
