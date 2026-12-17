import "server-only";
import type { z } from "zod";
import type { carModelSchema, manufacturerSchema } from "@/lib/validation/entities";
import { audited, type Actor } from "./audit";
import { createRow, deleteRow, rememberOldSlug, resolveSlug } from "./crud";

type Input = z.infer<typeof manufacturerSchema>;

export async function createManufacturer(actor: Actor, input: Input) {
  return audited(actor, `Created manufacturer ${input.name}`, async (tx, log) => {
    const slug = await resolveSlug(tx, "manufacturer", input.slug, input.name);
    const row = await tx.manufacturer.create({ data: { ...input, slug } });
    await log.created("Manufacturer", row);
    return row;
  });
}

export async function updateManufacturer(actor: Actor, id: string, input: Input, reason?: string | null) {
  return audited(
    actor,
    `Updated manufacturer ${input.name}`,
    async (tx, log) => {
      const before = await tx.manufacturer.findUniqueOrThrow({ where: { id } });
      const slug = await resolveSlug(tx, "manufacturer", input.slug ?? before.slug, input.name, id);
      const after = await tx.manufacturer.update({ where: { id }, data: { ...input, slug } });
      await rememberOldSlug(tx, "Manufacturer", id, before.slug, slug);
      await log.updated("Manufacturer", before, after);
      return after;
    },
    { reason },
  );
}

export const deleteManufacturer = (actor: Actor, id: string) => deleteRow(actor, "Manufacturer", "manufacturer", id, "Deleted manufacturer");

export const addCarModel = (actor: Actor, input: z.infer<typeof carModelSchema>) =>
  createRow(actor, "CarModel", "carModel", input, `Added car model "${input.name}"`);
export const deleteCarModel = (actor: Actor, id: string) => deleteRow(actor, "CarModel", "carModel", id, "Removed car model");
