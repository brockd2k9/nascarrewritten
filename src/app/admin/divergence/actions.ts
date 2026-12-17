"use server";

import { createDivergence, deleteDivergence, updateDivergence } from "@/domain/divergence";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { divergenceSchema } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";

export async function createDivergenceAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, divergenceSchema, async (d, actor) => `/admin/divergence/${(await createDivergence(actor, d)).id}?saved=1`);
}
export async function updateDivergenceAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, divergenceSchema, async (d, actor, reason) => {
    await updateDivergence(actor, id, d, reason);
    return `/admin/divergence/${id}?saved=1`;
  });
}
export async function deleteDivergenceAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteDivergence(actor, id);
    return "/admin/divergence";
  });
}
