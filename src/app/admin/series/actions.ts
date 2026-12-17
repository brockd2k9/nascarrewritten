"use server";

import { addSeriesName, createSeries, deleteSeries, deleteSeriesName, updateSeries } from "@/domain/series";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { seriesNameSchema, seriesSchema } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";

export async function createSeriesAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, seriesSchema, async (d, actor) => `/admin/series/${(await createSeries(actor, d)).id}?saved=1`);
}
export async function updateSeriesAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, seriesSchema, async (d, actor, reason) => {
    await updateSeries(actor, id, d, reason);
    return `/admin/series/${id}?saved=1`;
  });
}
export async function deleteSeriesAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteSeries(actor, id);
    return "/admin/series";
  });
}
export async function addSeriesNameAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, seriesNameSchema, async (d, actor) => {
    await addSeriesName(actor, d);
    return `/admin/series/${d.seriesId}?saved=1`;
  });
}
export async function deleteSeriesNameAction(id: string, seriesId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteSeriesName(actor, id);
    return `/admin/series/${seriesId}`;
  });
}
