"use server";

import { createRace, deleteRace, updateRace } from "@/domain/races";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { raceSchema } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";

export async function createRaceAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, raceSchema, async (d, actor) => `/admin/races/${(await createRace(actor, d)).id}?saved=1`);
}
export async function updateRaceAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, raceSchema, async (d, actor, reason) => {
    await updateRace(actor, id, d, reason);
    return `/admin/races/${id}?saved=1`;
  });
}
export async function deleteRaceAction(id: string, seasonId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteRace(actor, id);
    return `/admin/seasons/${seasonId}`;
  });
}
