import "server-only";
import type { z } from "zod";
import { displayName } from "@/lib/format";
import type { personAliasSchema, personSchema, timelineEventSchema } from "@/lib/validation/entities";
import { audited, type Actor } from "./audit";
import { createRow, deleteRow, rememberOldSlug, resolveSlug } from "./crud";

type PersonInput = z.infer<typeof personSchema>;

function personData(input: PersonInput) {
  const { birth, death, slug: _slug, ...rest } = input;
  void _slug;
  return {
    ...rest,
    birthDate: birth?.date ?? null,
    birthDatePrecision: birth?.precision ?? "UNKNOWN",
    deathDate: death?.date ?? null,
    deathDatePrecision: death?.precision ?? "UNKNOWN",
  } as const;
}

export async function createPerson(actor: Actor, input: PersonInput) {
  const name = displayName(input);
  return audited(actor, `Created person ${name}`, async (tx, log) => {
    const slug = await resolveSlug(tx, "person", input.slug, name);
    const row = await tx.person.create({ data: { ...personData(input), slug } });
    await log.created("Person", row);
    return row;
  });
}

export async function updatePerson(actor: Actor, id: string, input: PersonInput, reason?: string | null) {
  const name = displayName(input);
  return audited(
    actor,
    `Updated person ${name}`,
    async (tx, log) => {
      const before = await tx.person.findUniqueOrThrow({ where: { id } });
      const slug = await resolveSlug(tx, "person", input.slug ?? before.slug, name, id);
      const after = await tx.person.update({ where: { id }, data: { ...personData(input), slug } });
      await rememberOldSlug(tx, "Person", id, before.slug, slug);
      await log.updated("Person", before, after);
      return after;
    },
    { reason },
  );
}

export const deletePerson = (actor: Actor, id: string) => deleteRow(actor, "Person", "person", id, "Deleted person");

export const addAlias = (actor: Actor, input: z.infer<typeof personAliasSchema>) =>
  createRow(actor, "PersonAlias", "personAlias", input, `Added alias "${input.alias}"`);
export const deleteAlias = (actor: Actor, id: string) => deleteRow(actor, "PersonAlias", "personAlias", id, "Removed alias");

export const addTimelineEvent = (actor: Actor, input: z.infer<typeof timelineEventSchema>) => {
  const { when, ...rest } = input;
  return createRow(
    actor,
    "PersonTimelineEvent",
    "personTimelineEvent",
    { ...rest, date: when?.date ?? null, datePrecision: when?.precision ?? "UNKNOWN" },
    `Added timeline event "${input.title}"`,
  );
};
export const deleteTimelineEvent = (actor: Actor, id: string) =>
  deleteRow(actor, "PersonTimelineEvent", "personTimelineEvent", id, "Removed timeline event");
