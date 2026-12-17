import "server-only";
import type { z } from "zod";
import type { ContentKind } from "@/generated/prisma/enums";
import { fromDateInput } from "@/lib/dates";
import { DomainError } from "@/lib/validation/form";
import type { contentDocumentSchema, revisionSchema } from "@/lib/validation/entities";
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

export async function updateDocumentMeta(
  actor: Actor,
  id: string,
  input: { title: string; slug: string | null; inUniverseDate: string | null },
) {
  return audited(actor, `Updated document details: ${input.title}`, async (tx, log) => {
    const before = await tx.contentDocument.findUniqueOrThrow({ where: { id } });
    const slug = before.kind === "ARTICLE" ? await resolveSlug(tx, "contentDocument", input.slug ?? before.slug, input.title, id) : null;
    const after = await tx.contentDocument.update({
      where: { id },
      data: { title: input.title, slug, inUniverseDate: input.inUniverseDate ? fromDateInput(input.inUniverseDate) : null },
    });
    await log.updated("ContentDocument", before, after);
    return after;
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
  input: z.infer<typeof revisionSchema>,
  /** Text that came from an AI-assisted revision keeps that origin (and its approval requirement). */
  origin: "MANUAL" | "AI_ASSISTED" | "IMPORTED" = "MANUAL",
) {
  return audited(actor, "Saved draft", async (tx, log) => {
    const latest = await tx.contentRevision.findFirst({
      where: { documentId, status: { in: ["DRAFT", "PENDING_REVIEW"] } },
      orderBy: { createdAt: "desc" },
    });
    if (latest) {
      const after = await tx.contentRevision.update({
        where: { id: latest.id },
        data: { body: input.body, summary: input.summary, ...(origin === "AI_ASSISTED" ? { origin } : {}) },
      });
      await log.updated("ContentRevision", latest, after);
      await tx.contentDocument.update({ where: { id: documentId }, data: { updatedAt: new Date() } });
      return after;
    }
    const row = await tx.contentRevision.create({
      data: { documentId, body: input.body, summary: input.summary, origin, status: "DRAFT", authorId: actor.id },
    });
    await log.created("ContentRevision", row);
    await tx.contentDocument.update({ where: { id: documentId }, data: { updatedAt: new Date() } });
    return row;
  });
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
    const docAfter = await tx.contentDocument.update({ where: { id: doc.id }, data: { publishedRevisionId: rev.id } });
    await log.updated("ContentDocument", doc, docAfter);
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
    { body: rev.body, summary: `Restored from revision of ${rev.createdAt.toISOString().slice(0, 10)}` },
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
