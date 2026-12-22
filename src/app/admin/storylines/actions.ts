"use server";

import {
  addStorylineBeat,
  addStorylineLink,
  createStoryline,
  decideStoryline,
  deleteStoryline,
  deleteStorylineBeat,
  linkStorylineDecision,
  removeStorylineLink,
  updateStoryline,
} from "@/domain/storylines";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { db } from "@/lib/db";
import { refreshStorylineArticle } from "@/domain/storyline-news";
import { decisionSchema, storylineBeatSchema, storylineLinkSchema, storylineSchema } from "@/lib/validation/canon";
import { optId } from "@/lib/validation/form";
import type { ActionState } from "@/lib/validation/form";
import { z } from "zod";

const back = (id: string, hash = "") => `/admin/storylines/${id}?saved=${Date.now().toString(36)}${hash}`;

export async function createStorylineAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, storylineSchema, async (d, actor) => `/admin/storylines/${(await createStoryline(actor, d)).id}?saved=1`);
}
export async function updateStorylineAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, storylineSchema, async (d, actor, reason) => {
    await updateStoryline(actor, id, d, reason);
    return back(id);
  });
}
export async function decideStorylineAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, decisionSchema, async (d, actor) => {
    await decideStoryline(actor, id, d);
    return back(id);
  });
}
export async function writeStorylineArticleAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await refreshStorylineArticle(actor, id);
    return back(id);
  });
}
export async function writeAllStorylineArticlesAction(_p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    const rows = await db.storyline.findMany({ where: { decision: "APPROVED" }, select: { id: true } });
    for (const r of rows) await refreshStorylineArticle(actor, r.id);
    return "/admin/storylines";
  });
}
export async function deleteStorylineAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteStoryline(actor, id);
    return "/admin/storylines";
  });
}
export async function addStorylineLinkAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, storylineLinkSchema, async (d, actor) => {
    await addStorylineLink(actor, id, d.ref, d.role);
    return back(id, "#links");
  });
}
export async function linkStorylineDecisionAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, z.object({ divergenceNoteId: optId().refine((v) => !!v, "Choose a decision") }), async (d, actor) => {
    await linkStorylineDecision(actor, id, d.divergenceNoteId!);
    return back(id, "#links");
  });
}
export async function removeStorylineLinkAction(id: string, linkId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await removeStorylineLink(actor, linkId);
    return back(id, "#links");
  });
}
export async function addStorylineBeatAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, storylineBeatSchema, async (d, actor) => {
    await addStorylineBeat(actor, id, d);
    return back(id, "#beats");
  });
}
export async function deleteStorylineBeatAction(id: string, beatId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteStorylineBeat(actor, beatId);
    return back(id, "#beats");
  });
}
