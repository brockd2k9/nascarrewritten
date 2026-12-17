"use server";

import { createAdjustment, deleteAdjustment } from "@/domain/adjustments";
import { createSeason, deleteSeason, updateSeason } from "@/domain/seasons";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { seasonSchema } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";
import { adjustmentSchema } from "@/lib/validation/results";

export async function createSeasonAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, seasonSchema, async (d, actor) => `/admin/seasons/${(await createSeason(actor, d)).id}?saved=1`);
}
export async function updateSeasonAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, seasonSchema, async (d, actor, reason) => {
    await updateSeason(actor, id, d, reason);
    return `/admin/seasons/${id}?saved=1`;
  });
}
export async function deleteSeasonAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteSeason(actor, id);
    return "/admin/seasons";
  });
}

export async function createAdjustmentAction(seasonId: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, adjustmentSchema, async (d, actor) => {
    await createAdjustment(actor, seasonId, d);
    return `/admin/seasons/${seasonId}?saved=1`;
  });
}
export async function deleteAdjustmentAction(seasonId: string, id: string, _p: ActionState, fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteAdjustment(actor, seasonId, id, String(fd.get("_reason") ?? "").trim() || null);
    return `/admin/seasons/${seasonId}?saved=1`;
  });
}
