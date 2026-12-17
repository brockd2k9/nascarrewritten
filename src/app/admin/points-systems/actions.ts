"use server";

import { createPointsSystem, deletePointsSystem, updatePointsSystem } from "@/domain/points";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { pointsSystemFormSchema } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";

export async function createPointsSystemAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, pointsSystemFormSchema, async (d, actor) => `/admin/points-systems/${(await createPointsSystem(actor, d)).id}?saved=1`);
}
export async function updatePointsSystemAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, pointsSystemFormSchema, async (d, actor, reason) => {
    await updatePointsSystem(actor, id, d, reason);
    return `/admin/points-systems/${id}?saved=1`;
  });
}
export async function deletePointsSystemAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deletePointsSystem(actor, id);
    return "/admin/points-systems";
  });
}
