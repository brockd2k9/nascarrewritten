import "server-only";
import type { z } from "zod";
import type { seriesNameSchema, seriesSchema } from "@/lib/validation/entities";
import { audited, type Actor } from "./audit";
import { createRow, deleteRow, rememberOldSlug, resolveSlug } from "./crud";

type SeriesInput = z.infer<typeof seriesSchema>;

export async function createSeries(actor: Actor, input: SeriesInput) {
  return audited(actor, `Created series ${input.name}`, async (tx, log) => {
    const slug = await resolveSlug(tx, "series", input.slug, input.shortName ?? input.name);
    const row = await tx.series.create({ data: { ...input, slug, sortOrder: input.sortOrder ?? 0 } });
    await log.created("Series", row);
    return row;
  });
}

export async function updateSeries(actor: Actor, id: string, input: SeriesInput, reason?: string | null) {
  return audited(
    actor,
    `Updated series ${input.name}`,
    async (tx, log) => {
      const before = await tx.series.findUniqueOrThrow({ where: { id } });
      const slug = await resolveSlug(tx, "series", input.slug ?? before.slug, input.name, id);
      const after = await tx.series.update({ where: { id }, data: { ...input, slug, sortOrder: input.sortOrder ?? 0 } });
      await rememberOldSlug(tx, "Series", id, before.slug, slug);
      await log.updated("Series", before, after);
      return after;
    },
    { reason },
  );
}

export const deleteSeries = (actor: Actor, id: string) => deleteRow(actor, "Series", "series", id, "Deleted series");

export const addSeriesName = (actor: Actor, input: z.infer<typeof seriesNameSchema>) =>
  createRow(actor, "SeriesName", "seriesName", input, `Added series name "${input.name}"`);
export const deleteSeriesName = (actor: Actor, id: string) => deleteRow(actor, "SeriesName", "seriesName", id, "Removed series name");
