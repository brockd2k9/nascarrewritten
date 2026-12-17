import "server-only";
import type { z } from "zod";
import { DomainError } from "@/lib/validation/form";
import type { pointsSystemFormSchema } from "@/lib/validation/entities";
import { parsePositionList, positionTableRulesSchema, type PositionTableRules } from "@/lib/validation/points";
import { audited, type Actor } from "./audit";
import { rememberOldSlug, resolveSlug } from "./crud";

type FormInput = z.infer<typeof pointsSystemFormSchema>;

export function rulesFromForm(input: FormInput): PositionTableRules {
  const positions = parsePositionList(input.positions);
  if (!positions) throw new DomainError("Points table must be a list of whole numbers.", { positions: ["Use whole numbers separated by commas"] });
  const parsed = positionTableRulesSchema.safeParse({
    positions,
    beyondTable: input.beyondTable ?? 0,
    ledLapBonus: input.ledLapBonus ?? 0,
    mostLapsLedBonus: input.mostLapsLedBonus ?? 0,
    disqualifiedEarnPoints: input.disqualifiedEarnPoints,
    tiebreakers: input.tiebreakers,
  });
  if (!parsed.success) throw new DomainError("The points rules are invalid.", { positions: [parsed.error.issues[0]?.message ?? "Invalid"] });
  return parsed.data;
}

export async function createPointsSystem(actor: Actor, input: FormInput) {
  const rules = rulesFromForm(input);
  return audited(actor, `Created points system ${input.name}`, async (tx, log) => {
    const slug = await resolveSlug(tx, "pointsSystem", input.slug, input.name);
    const row = await tx.pointsSystem.create({
      data: { slug, name: input.name, description: input.description, kind: "POSITION_TABLE", rules },
    });
    await log.created("PointsSystem", row);
    return row;
  });
}

export async function updatePointsSystem(actor: Actor, id: string, input: FormInput, reason?: string | null) {
  const rules = rulesFromForm(input);
  return audited(
    actor,
    `Updated points system ${input.name}`,
    async (tx, log) => {
      const before = await tx.pointsSystem.findUniqueOrThrow({ where: { id } });
      const lockedUsers = await tx.season.count({
        where: { isLocked: true, OR: [{ driverPointsSystemId: id }, { ownerPointsSystemId: id }] },
      });
      if (lockedUsers > 0 && JSON.stringify(before.rules) !== JSON.stringify(rules)) {
        throw new DomainError(
          `This points system is used by ${lockedUsers} locked season(s). Unlock them, or create a new points system instead of changing the rules.`,
        );
      }
      const slug = await resolveSlug(tx, "pointsSystem", input.slug ?? before.slug, input.name, id);
      const after = await tx.pointsSystem.update({
        where: { id },
        data: { slug, name: input.name, description: input.description, rules },
      });
      await rememberOldSlug(tx, "PointsSystem", id, before.slug, slug);
      await log.updated("PointsSystem", before, after);
      return after;
    },
    { reason },
  );
}

export async function deletePointsSystem(actor: Actor, id: string) {
  return audited(actor, "Deleted points system", async (tx, log) => {
    const before = await tx.pointsSystem.findUniqueOrThrow({ where: { id } });
    const uses = await tx.season.count({ where: { OR: [{ driverPointsSystemId: id }, { ownerPointsSystemId: id }] } });
    const raceUses = await tx.race.count({ where: { pointsSystemOverrideId: id } });
    if (uses + raceUses > 0) throw new DomainError(`This points system is assigned to ${uses} season(s) and ${raceUses} race(s).`);
    await tx.pointsSystem.delete({ where: { id } });
    await log.deleted("PointsSystem", before);
  });
}
