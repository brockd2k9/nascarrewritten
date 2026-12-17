"use server";

import { addCarModel, createManufacturer, deleteCarModel, deleteManufacturer, updateManufacturer } from "@/domain/manufacturers";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { carModelSchema, manufacturerSchema } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";

export async function createManufacturerAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, manufacturerSchema, async (d, actor) => `/admin/manufacturers/${(await createManufacturer(actor, d)).id}?saved=1`);
}
export async function updateManufacturerAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, manufacturerSchema, async (d, actor, reason) => {
    await updateManufacturer(actor, id, d, reason);
    return `/admin/manufacturers/${id}?saved=1`;
  });
}
export async function deleteManufacturerAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteManufacturer(actor, id);
    return "/admin/manufacturers";
  });
}
export async function addCarModelAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, carModelSchema, async (d, actor) => {
    await addCarModel(actor, d);
    return `/admin/manufacturers/${d.manufacturerId}?saved=1`;
  });
}
export async function deleteCarModelAction(id: string, manufacturerId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteCarModel(actor, id);
    return `/admin/manufacturers/${manufacturerId}`;
  });
}
