import "server-only";
import { db, type Tx } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import { universeOf } from "@/editorial/analyze";
import { ATTRIBUTE_BY_KEY, periodsOverlap, ratingInputSchema, type RatingInput, type SubjectType } from "@/simulation/attributes";
import { eraOverlap, eraSettingsSchema, type EraSettings } from "@/simulation/era";
import { audited, type Actor } from "./audit";

/**
 * Simulation ratings and historical eras. These are simulation inputs, not
 * archive facts: they never reach a public page or a statistic. Every change
 * is audited like any other write.
 */

const SUBJECT_FIELD: Record<SubjectType, "personId" | "teamId" | "manufacturerId" | "layoutId"> = {
  DRIVER: "personId",
  TEAM: "teamId",
  MANUFACTURER: "manufacturerId",
  TRACK_LAYOUT: "layoutId",
};

export async function subjectLabel(tx: Tx | typeof db, type: SubjectType, id: string): Promise<string | null> {
  if (type === "DRIVER") {
    const p = await tx.person.findUnique({ where: { id }, select: { firstName: true, lastName: true } });
    return p ? `${p.firstName} ${p.lastName}` : null;
  }
  if (type === "TEAM") return (await tx.team.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;
  if (type === "MANUFACTURER") return (await tx.manufacturer.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;
  const l = await tx.trackLayout.findUnique({ where: { id }, select: { name: true, track: { select: { name: true } } } });
  return l ? `${l.track.name} — ${l.name}` : null;
}

async function checkRating(tx: Tx, type: SubjectType, subjectId: string, input: RatingInput, excludeId?: string, seriesId = "") {
  const parsed = ratingInputSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (fieldErrors[i.path.join(".")] ??= []).push(i.message);
    throw new DomainError("Please correct the highlighted fields.", fieldErrors);
  }
  const def = ATTRIBUTE_BY_KEY.get(`${type}:${input.attribute}`);
  if (!def) throw new DomainError(`"${input.attribute}" is not a ${type.toLowerCase().replace("_", " ")} attribute.`);
  const u = await universeOf(tx);
  if (input.seasonFrom > u.currentYear) {
    throw new DomainError(`The universe stands at ${u.currentYear}. A rating cannot begin in ${input.seasonFrom}: later seasons are not known yet.`, { seasonFrom: ["After the universe date"] });
  }
  if (input.researchId && !(await tx.researchReference.findUnique({ where: { id: input.researchId }, select: { id: true } }))) {
    throw new DomainError("That research reference does not exist.", { researchId: ["Not found"] });
  }
  const label = await subjectLabel(tx, type, subjectId);
  if (!label) throw new DomainError("That record does not exist.");
  const others = await tx.simRating.findMany({ where: { subjectType: type, subjectId, attribute: input.attribute, seriesId, id: excludeId ? { not: excludeId } : undefined } });
  const clash = others.find((o) => periodsOverlap(o, input));
  if (clash) {
    throw new DomainError(
      `${def.label} already has a value for ${clash.seasonFrom}–${clash.seasonTo ?? "onward"}. End that period first (set its last season) so each season has one value.`,
      { seasonFrom: ["Overlaps an existing period"] },
    );
  }
  return { def, label };
}

/** `seriesId` "" is a rating for every series; a series' own rating counts only in its races. */
export async function addRating(actor: Actor, type: SubjectType, subjectId: string, input: RatingInput, seriesId = "") {
  if (seriesId && !(await db.series.count({ where: { id: seriesId } }))) throw new DomainError("That series does not exist.");
  return audited(actor, `Simulation rating`, async (tx, log) => {
    const { def, label } = await checkRating(tx, type, subjectId, input, undefined, seriesId);
    const row = await tx.simRating.create({
      data: { subjectType: type, subjectId, seriesId, [SUBJECT_FIELD[type]]: subjectId, ...input, explanation: input.explanation?.trim() || null, createdById: actor.id },
    });
    await log.created("SimRating", row);
    await tx.changeSet.update({ where: { id: log.changeSetId }, data: { summary: `Simulation rating: ${label} — ${def.label} ${input.value} from ${input.seasonFrom}` } });
    return row;
  });
}

export async function updateRating(actor: Actor, id: string, input: RatingInput, reason?: string | null) {
  return audited(
    actor,
    "Updated simulation rating",
    async (tx, log) => {
      const before = await tx.simRating.findUniqueOrThrow({ where: { id } });
      if (before.attribute !== input.attribute) throw new DomainError("The attribute of a rating cannot change; add a new rating instead.");
      await checkRating(tx, before.subjectType, before.subjectId, input, id, before.seriesId);
      const after = await tx.simRating.update({ where: { id }, data: { ...input, explanation: input.explanation?.trim() || null } });
      await log.updated("SimRating", before, after);
      return after;
    },
    { reason },
  );
}

export async function deleteRating(actor: Actor, id: string) {
  return audited(actor, "Removed a simulation rating", async (tx, log) => {
    const before = await tx.simRating.findUniqueOrThrow({ where: { id } });
    await tx.simRating.delete({ where: { id } });
    await log.deleted("SimRating", before);
  });
}

// ───────────── Eras ─────────────

export interface EraInput {
  name: string;
  startYear: number;
  endYear: number;
  settings: EraSettings;
  notes: string | null;
}

async function checkEra(tx: Tx, input: EraInput, id?: string) {
  if (input.endYear < input.startYear) throw new DomainError("The era ends before it begins.", { endYear: ["Before the start"] });
  if (input.startYear < 1948) throw new DomainError("The universe begins in 1948.", { startYear: ["Before 1948"] });
  const u = await universeOf(tx);
  if (input.endYear > u.currentYear) throw new DomainError(`The universe stands at ${u.currentYear}; an era cannot extend past it yet.`, { endYear: ["After the universe date"] });
  const parsed = eraSettingsSchema.safeParse(input.settings);
  if (!parsed.success) throw new DomainError(parsed.error.issues.map((i) => i.message).join(" "));
  const all = await tx.simEra.findMany({ select: { id: true, name: true, startYear: true, endYear: true } });
  const clash = eraOverlap(all, { id, startYear: input.startYear, endYear: input.endYear });
  if (clash) throw new DomainError(`Overlaps "${clash.name}" (${clash.startYear}–${clash.endYear}). Each season belongs to one era.`, { startYear: ["Overlaps another era"] });
}

export async function createEra(actor: Actor, input: EraInput) {
  return audited(actor, `Simulation era: ${input.name}`, async (tx, log) => {
    await checkEra(tx, input);
    const row = await tx.simEra.create({ data: { ...input, settings: input.settings } });
    await log.created("SimEra", row);
    return row;
  });
}

export async function updateEra(actor: Actor, id: string, input: EraInput, reason?: string | null) {
  return audited(
    actor,
    `Updated simulation era: ${input.name}`,
    async (tx, log) => {
      await checkEra(tx, input, id);
      const before = await tx.simEra.findUniqueOrThrow({ where: { id } });
      const after = await tx.simEra.update({ where: { id }, data: { ...input, settings: input.settings } });
      await log.updated("SimEra", before, after);
      return after;
    },
    { reason },
  );
}

export async function deleteEra(actor: Actor, id: string) {
  return audited(actor, "Removed a simulation era", async (tx, log) => {
    const before = await tx.simEra.findUniqueOrThrow({ where: { id } });
    await tx.simEra.delete({ where: { id } });
    await log.deleted("SimEra", before);
  });
}
