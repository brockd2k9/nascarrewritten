"use server";

import { createResearch, deleteResearch, updateResearch } from "@/domain/canon";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { researchSchema } from "@/lib/validation/canon";
import type { ActionState } from "@/lib/validation/form";

export async function createResearchAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, researchSchema, async (d, actor) => `/admin/research/${(await createResearch(actor, d)).id}?saved=1`);
}
export async function updateResearchAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, researchSchema, async (d, actor, reason) => {
    await updateResearch(actor, id, d, reason);
    return `/admin/research/${id}?saved=1`;
  });
}
export async function deleteResearchAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteResearch(actor, id);
    return "/admin/research";
  });
}
