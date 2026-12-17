"use server";

import { z } from "zod";
import {
  createDocument,
  deleteDocument,
  discardDraft,
  publishRevision,
  restoreRevisionAsDraft,
  saveDraft,
  unpublishDocument,
  updateDocumentMeta,
} from "@/domain/content";
import { generateDraft } from "@/domain/ai-draft";
import { markReviewed, setRelations } from "@/domain/content";
import { linkMedia, unlinkMedia, updateMediaLink } from "@/domain/media";
import { analyzeDocument } from "@/editorial/analyze";
import { resolveRef } from "@/editorial/refs";
import { cleanSections, composeBody } from "@/editorial/sections";
import { toDocInput } from "@/editorial/stale";
import { applyTokens } from "@/editorial/tokens";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { requireAdmin } from "@/lib/auth/guard";
import { db } from "@/lib/db";
import { contentDocumentSchema, revisionSchema } from "@/lib/validation/entities";
import { checkbox, DomainError, optDate, optEnum, optText, reqText, slugField, type ActionState } from "@/lib/validation/form";

export async function createDocumentAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, contentDocumentSchema, async (d, actor) => `/admin/content/${(await createDocument(actor, d)).id}`);
}

const CATEGORIES = ["RACE_REPORT", "DRIVER_NEWS", "TEAM_NEWS", "CHAMPIONSHIP_UPDATE", "MANUFACTURER_NEWS", "TRACK_NEWS", "RULE_CHANGE", "HISTORICAL_DEVELOPMENT", "INTERVIEW", "FEATURE"] as const;
const metaSchema = z.object({
  title: reqText(200),
  slug: slugField(),
  inUniverseDate: optDate(),
  subtitle: optText(300),
  byline: optText(120),
  category: optEnum(CATEGORIES),
  tags: optText(500),
  featured: checkbox(),
});
export async function updateMetaAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, metaSchema, async (d, actor) => {
    await updateDocumentMeta(actor, id, { ...d, tags: (d.tags ?? "").split(",") });
    return `/admin/content/${id}?saved=1`;
  });
}

export async function saveDraftAction(documentId: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, revisionSchema, async (d, actor) => {
    const sections = sectionsFromForm(fd);
    await saveDraft(actor, documentId, { ...d, sections });
    return `/admin/content/${documentId}?saved=1`;
  });
}

export async function publishAction(documentId: string, revisionId: string, _p: ActionState, fd: FormData) {
  const confirmAiReview = fd.get("confirmAiReview") === "on";
  return handleCommand(async (actor) => {
    await publishRevision(actor, revisionId, { confirmAiReview });
    return `/admin/content/${documentId}?published=1`;
  });
}

export async function unpublishAction(documentId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await unpublishDocument(actor, documentId);
    return `/admin/content/${documentId}`;
  });
}

export async function discardDraftAction(documentId: string, revisionId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await discardDraft(actor, revisionId);
    return `/admin/content/${documentId}`;
  });
}

export async function restoreRevisionAction(documentId: string, revisionId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await restoreRevisionAsDraft(actor, revisionId);
    return `/admin/content/${documentId}?saved=1`;
  });
}

export async function deleteDocumentAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteDocument(actor, id);
    return "/admin/content";
  });
}

/** Structured editors post one field per section: section.<key>. */
function sectionsFromForm(fd: FormData): Record<string, string> | null {
  const out: Record<string, string> = {};
  let any = false;
  for (const [k, v] of fd.entries()) {
    if (k.startsWith("section.") && typeof v === "string") {
      out[k.slice(8)] = v;
      any = true;
    }
  }
  return any ? out : null;
}

export interface PreviewResult {
  markdown: string;
  issues: { level: string; code: string; message: string; excerpt?: string; section?: string }[];
  errors: number;
  warnings: number;
  words: number;
}

/** Live preview: tokens resolved from the engine, and the fact check, without saving. */
export async function previewDraftAction(documentId: string, sections: Record<string, string>): Promise<PreviewResult> {
  await requireAdmin();
  const doc = await db.contentDocument.findUniqueOrThrow({ where: { id: documentId }, include: { relations: true } });
  const clean = cleanSections(doc.kind, sections);
  const body = composeBody(doc.kind, clean);
  const a = await analyzeDocument(db, toDocInput(doc, { body, sections: clean }));
  return {
    markdown: applyTokens(body, a.tokens, { showErrors: true }),
    issues: a.check.issues,
    errors: a.check.errors,
    warnings: a.check.warnings,
    words: body.trim() ? body.trim().split(/\s+/).length : 0,
  };
}

const genSchema = z.object({ mode: z.enum(["template", "ai"]), brief: optText(1000) });
export async function generateDraftAction(documentId: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, genSchema, async (d, actor) => {
    await generateDraft(actor, documentId, { mode: d.mode, brief: d.brief });
    return `/admin/content/${documentId}?drafted=1`;
  });
}

const refSchema = z.object({ ref: reqText(200) });
export async function addRelationAction(documentId: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, refSchema, async (d, actor) => {
    const r = await resolveRef(d.ref);
    if (r.field === "documentId") throw new DomainError("Link drivers, races, teams, tracks, manufacturers or seasons.");
    const existing = await db.contentRelation.findMany({ where: { documentId } });
    const keep = existing.map(({ personId, teamId, trackId, manufacturerId, raceId, seasonId }) => ({ personId, teamId, trackId, manufacturerId, raceId, seasonId }));
    await setRelations(actor, documentId, [...keep, { [r.field]: r.id }]);
    return `/admin/content/${documentId}?saved=1`;
  });
}

export async function removeRelationAction(documentId: string, relationId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    const existing = await db.contentRelation.findMany({ where: { documentId } });
    const keep = existing.filter((e) => e.id !== relationId).map(({ personId, teamId, trackId, manufacturerId, raceId, seasonId }) => ({ personId, teamId, trackId, manufacturerId, raceId, seasonId }));
    await setRelations(actor, documentId, keep);
    return `/admin/content/${documentId}?saved=1`;
  });
}

const reviewSchema = z.object({ note: optText(500) });
export async function markReviewedAction(documentId: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, reviewSchema, async (d, actor) => {
    await markReviewed(actor, documentId, d.note);
    return `/admin/content/${documentId}?saved=1`;
  });
}

const placeSchema = z.object({ media: reqText(200), role: z.enum(["PRIMARY", "GALLERY"]).default("GALLERY"), caption: optText(500) });
export async function placeMediaAction(documentId: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, placeSchema, async (d, actor) => {
    const slug = d.media.replace(/^media:/, "").trim();
    const m = await db.mediaAsset.findUnique({ where: { slug }, select: { id: true } });
    if (!m) throw new DomainError(`No image with the slug "${slug}" is in the media library.`, { media: ["Not found"] });
    await linkMedia(actor, m.id, { documentId }, { role: d.role, caption: d.caption });
    return `/admin/content/${documentId}?saved=1`;
  });
}

export async function moveMediaLinkAction(documentId: string, linkId: string, move: -1 | 1, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await updateMediaLink(actor, linkId, { move });
    return `/admin/content/${documentId}`;
  });
}

export async function unlinkMediaAction(documentId: string, linkId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await unlinkMedia(actor, linkId);
    return `/admin/content/${documentId}`;
  });
}
