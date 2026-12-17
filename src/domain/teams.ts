import "server-only";
import type { z } from "zod";
import type { ownershipSchema, teamNameSchema, teamSchema } from "@/lib/validation/entities";
import { audited, type Actor } from "./audit";
import { createRow, deleteRow, rememberOldSlug, resolveSlug } from "./crud";

type TeamInput = z.infer<typeof teamSchema>;

export async function createTeam(actor: Actor, input: TeamInput) {
  return audited(actor, `Created team ${input.name}`, async (tx, log) => {
    const slug = await resolveSlug(tx, "team", input.slug, input.name);
    const row = await tx.team.create({ data: { ...input, slug } });
    await log.created("Team", row);
    return row;
  });
}

export async function updateTeam(actor: Actor, id: string, input: TeamInput, reason?: string | null) {
  return audited(
    actor,
    `Updated team ${input.name}`,
    async (tx, log) => {
      const before = await tx.team.findUniqueOrThrow({ where: { id } });
      const slug = await resolveSlug(tx, "team", input.slug ?? before.slug, input.name, id);
      const after = await tx.team.update({ where: { id }, data: { ...input, slug } });
      await rememberOldSlug(tx, "Team", id, before.slug, slug);
      await log.updated("Team", before, after);
      return after;
    },
    { reason },
  );
}

export const deleteTeam = (actor: Actor, id: string) => deleteRow(actor, "Team", "team", id, "Deleted team");

export const addTeamName = (actor: Actor, input: z.infer<typeof teamNameSchema>) =>
  createRow(actor, "TeamName", "teamName", input, `Added team name "${input.name}"`);
export const deleteTeamName = (actor: Actor, id: string) => deleteRow(actor, "TeamName", "teamName", id, "Removed team name");

export const addOwnership = (actor: Actor, input: z.infer<typeof ownershipSchema>) => {
  const { start, end, ...rest } = input;
  return createRow(
    actor,
    "TeamOwnership",
    "teamOwnership",
    {
      ...rest,
      startDate: start?.date ?? null,
      startPrecision: start?.precision ?? "UNKNOWN",
      endDate: end?.date ?? null,
      endPrecision: end?.precision ?? "UNKNOWN",
    },
    "Added team ownership",
  );
};
export const deleteOwnership = (actor: Actor, id: string) => deleteRow(actor, "TeamOwnership", "teamOwnership", id, "Removed team ownership");
