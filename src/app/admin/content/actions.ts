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
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { contentDocumentSchema, revisionSchema } from "@/lib/validation/entities";
import { optDate, reqText, slugField, type ActionState } from "@/lib/validation/form";

export async function createDocumentAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, contentDocumentSchema, async (d, actor) => `/admin/content/${(await createDocument(actor, d)).id}`);
}

const metaSchema = z.object({ title: reqText(200), slug: slugField(), inUniverseDate: optDate() });
export async function updateMetaAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, metaSchema, async (d, actor) => {
    await updateDocumentMeta(actor, id, d);
    return `/admin/content/${id}?saved=1`;
  });
}

export async function saveDraftAction(documentId: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, revisionSchema, async (d, actor) => {
    await saveDraft(actor, documentId, d);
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
