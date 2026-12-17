"use server";

import { addOwnership, addTeamName, createTeam, deleteOwnership, deleteTeam, deleteTeamName, updateTeam } from "@/domain/teams";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { ownershipSchema, teamNameSchema, teamSchema } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";

export async function createTeamAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, teamSchema, async (d, actor) => `/admin/teams/${(await createTeam(actor, d)).id}?saved=1`);
}
export async function updateTeamAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, teamSchema, async (d, actor, reason) => {
    await updateTeam(actor, id, d, reason);
    return `/admin/teams/${id}?saved=1`;
  });
}
export async function deleteTeamAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteTeam(actor, id);
    return "/admin/teams";
  });
}
export async function addTeamNameAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, teamNameSchema, async (d, actor) => {
    await addTeamName(actor, d);
    return `/admin/teams/${d.teamId}?saved=1`;
  });
}
export async function deleteTeamNameAction(id: string, teamId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteTeamName(actor, id);
    return `/admin/teams/${teamId}`;
  });
}
export async function addOwnershipAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, ownershipSchema, async (d, actor) => {
    await addOwnership(actor, d);
    return `/admin/teams/${d.teamId}?saved=1`;
  });
}
export async function deleteOwnershipAction(id: string, teamId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteOwnership(actor, id);
    return `/admin/teams/${teamId}`;
  });
}
