import "server-only";
import type { z } from "zod";
import type { trackLayoutSchema, trackNameSchema, trackSchema } from "@/lib/validation/entities";
import { audited, type Actor } from "./audit";
import { createRow, deleteRow, rememberOldSlug, resolveSlug, updateRow } from "./crud";

type TrackInput = z.infer<typeof trackSchema>;

export async function createTrack(actor: Actor, input: TrackInput) {
  return audited(actor, `Created track ${input.name}`, async (tx, log) => {
    const slug = await resolveSlug(tx, "track", input.slug, input.name);
    const row = await tx.track.create({ data: { ...input, slug } });
    await log.created("Track", row);
    return row;
  });
}

export async function updateTrack(actor: Actor, id: string, input: TrackInput, reason?: string | null) {
  return audited(
    actor,
    `Updated track ${input.name}`,
    async (tx, log) => {
      const before = await tx.track.findUniqueOrThrow({ where: { id } });
      const slug = await resolveSlug(tx, "track", input.slug ?? before.slug, input.name, id);
      const after = await tx.track.update({ where: { id }, data: { ...input, slug } });
      await rememberOldSlug(tx, "Track", id, before.slug, slug);
      await log.updated("Track", before, after);
      return after;
    },
    { reason },
  );
}

export const deleteTrack = (actor: Actor, id: string) => deleteRow(actor, "Track", "track", id, "Deleted track");

export const addTrackName = (actor: Actor, input: z.infer<typeof trackNameSchema>) =>
  createRow(actor, "TrackName", "trackName", input, `Added track name "${input.name}"`);
export const deleteTrackName = (actor: Actor, id: string) => deleteRow(actor, "TrackName", "trackName", id, "Removed track name");

export const addTrackLayout = (actor: Actor, input: z.infer<typeof trackLayoutSchema>) =>
  createRow(actor, "TrackLayout", "trackLayout", input, `Added track layout "${input.name}"`);
export const updateTrackLayout = (actor: Actor, id: string, input: z.infer<typeof trackLayoutSchema>, reason?: string | null) =>
  updateRow(actor, "TrackLayout", "trackLayout", id, input, `Updated track layout "${input.name}"`, reason);
export const deleteTrackLayout = (actor: Actor, id: string) => deleteRow(actor, "TrackLayout", "trackLayout", id, "Removed track layout");
