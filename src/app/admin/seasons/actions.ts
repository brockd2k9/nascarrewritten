"use server";

import { createAdjustment, deleteAdjustment } from "@/domain/adjustments";
import { after } from "next/server";
import { changeSeasonRide, followUpRideChange, seasonRideSchema } from "@/domain/season-rides";
import { removeDriver } from "@/domain/driver-removal";
import { createSeason, deleteSeason, updateSeason } from "@/domain/seasons";
import { db } from "@/lib/db";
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

export async function changeSeasonRideAction(seasonId: string, personId: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, seasonRideSchema, async (d, actor, reason) => {
    const next = await changeSeasonRide(actor, seasonId, personId, d, reason);
    after(() => followUpRideChange(actor, next).catch((e) => console.error("Articles after a ride change:", e)));
    return `/admin/seasons/${seasonId}/drivers/${personId}?saved=1`;
  });
}

/** Take a driver out of the whole season, or of one of its races (`raceId`). */
export async function removeDriverAction(seasonId: string, personId: string, raceId: string | null, _p: ActionState, fd: FormData) {
  return handleCommand(async (actor) => {
    const next = await removeDriver(actor, raceId ? { raceId } : { seasonId }, personId, String(fd.get("_reason") ?? "").trim() || null);
    after(() => followUpRideChange(actor, next).catch((e) => console.error("Articles after removing a driver:", e)));
    const more = raceId && (await db.raceEntry.count({ where: { driverId: personId, race: { seasonId } } })) > 0;
    return more ? `/admin/seasons/${seasonId}/drivers/${personId}?saved=1` : `/admin/seasons/${seasonId}/drivers?saved=1`;
  });
}
