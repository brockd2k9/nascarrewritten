"use server";

import { addAlias, addTimelineEvent, createPerson, deleteAlias, deletePerson, deleteTimelineEvent, updatePerson } from "@/domain/people";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { personAliasSchema, personSchema, timelineEventSchema } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";

export async function createPersonAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, personSchema, async (d, actor) => `/admin/people/${(await createPerson(actor, d)).id}?saved=1`);
}
export async function updatePersonAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, personSchema, async (d, actor, reason) => {
    await updatePerson(actor, id, d, reason);
    return `/admin/people/${id}?saved=1`;
  });
}
export async function deletePersonAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deletePerson(actor, id);
    return "/admin/people";
  });
}
export async function addAliasAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, personAliasSchema, async (d, actor) => {
    await addAlias(actor, d);
    return `/admin/people/${d.personId}?saved=1`;
  });
}
export async function deleteAliasAction(id: string, personId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteAlias(actor, id);
    return `/admin/people/${personId}`;
  });
}
export async function addTimelineAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, timelineEventSchema, async (d, actor) => {
    await addTimelineEvent(actor, d);
    return `/admin/people/${d.personId}?saved=1`;
  });
}
export async function deleteTimelineAction(id: string, personId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteTimelineEvent(actor, id);
    return `/admin/people/${personId}`;
  });
}
