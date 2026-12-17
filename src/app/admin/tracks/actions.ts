"use server";

import {
  addTrackLayout,
  addTrackName,
  createTrack,
  deleteTrack,
  deleteTrackLayout,
  deleteTrackName,
  updateTrack,
  updateTrackLayout,
} from "@/domain/tracks";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { trackLayoutSchema, trackNameSchema, trackSchema } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";

export async function createTrackAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, trackSchema, async (d, actor) => `/admin/tracks/${(await createTrack(actor, d)).id}?saved=1`);
}
export async function updateTrackAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, trackSchema, async (d, actor, reason) => {
    await updateTrack(actor, id, d, reason);
    return `/admin/tracks/${id}?saved=1`;
  });
}
export async function deleteTrackAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteTrack(actor, id);
    return "/admin/tracks";
  });
}
export async function addTrackNameAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, trackNameSchema, async (d, actor) => {
    await addTrackName(actor, d);
    return `/admin/tracks/${d.trackId}?saved=1`;
  });
}
export async function deleteTrackNameAction(id: string, trackId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteTrackName(actor, id);
    return `/admin/tracks/${trackId}`;
  });
}
export async function addLayoutAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, trackLayoutSchema, async (d, actor) => {
    await addTrackLayout(actor, d);
    return `/admin/tracks/${d.trackId}?saved=1`;
  });
}
export async function updateLayoutAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, trackLayoutSchema, async (d, actor, reason) => {
    await updateTrackLayout(actor, id, d, reason);
    return `/admin/tracks/${d.trackId}?saved=1`;
  });
}
export async function deleteLayoutAction(id: string, trackId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteTrackLayout(actor, id);
    return `/admin/tracks/${trackId}`;
  });
}
