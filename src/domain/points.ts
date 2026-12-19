import "server-only";
import type { z } from "zod";
import { DomainError } from "@/lib/validation/form";
import type { pointsSystemFormSchema } from "@/lib/validation/entities";
import type { Tx } from "@/lib/db";
import { parseDistanceBands, parsePositionList } from "@/lib/validation/points";
import { compositeRulesSchema, normalizeRules, type PointsRules, type RuleComponent } from "@/stats/rules";
import { audited, type Actor } from "./audit";
import { rememberOldSlug, resolveSlug } from "./crud";

type FormInput = z.infer<typeof pointsSystemFormSchema>;

/** Form fields → v2 rules. Components appear in a fixed, documented order. */
export function rulesFromForm(input: FormInput): PointsRules {
  const components: RuleComponent[] = [];
  if (input.positions) {
    const positions = parsePositionList(input.positions);
    if (!positions) throw new DomainError("Points table must be a list of whole numbers.", { positions: ["Use whole numbers separated by commas"] });
    components.push({ type: "POSITION_TABLE", positions, beyondTable: input.beyondTable ?? 0 });
  }
  if (input.distanceBands) {
    const parsed = parseDistanceBands(input.distanceBands);
    if ("error" in parsed) throw new DomainError("The distance bands are invalid.", { distanceBands: [parsed.error] });
    components.push({ type: "DISTANCE_BANDS", basis: input.distanceBasis, bands: parsed.bands });
  }
  const perLap = input.perLap === null ? 0 : Number(input.perLap);
  if (perLap > 0) components.push({ type: "LAPS_COMPLETED", perLap });
  if (input.startBonus) components.push({ type: "START_BONUS", points: input.startBonus });
  if (input.winBonus) components.push({ type: "WIN_BONUS", points: input.winBonus });
  if (input.ledLapBonus) components.push({ type: "LED_LAP_BONUS", points: input.ledLapBonus });
  if (input.mostLapsLedBonus) components.push({ type: "MOST_LAPS_LED_BONUS", points: input.mostLapsLedBonus });
  if (input.poleBonus) components.push({ type: "POLE_BONUS", points: input.poleBonus });
  if (input.qualifyingPositions) {
    const positions = parsePositionList(input.qualifyingPositions);
    if (!positions) throw new DomainError("Qualifying points must be whole numbers.", { qualifyingPositions: ["Use whole numbers separated by commas"] });
    components.push({ type: "QUALIFYING_TABLE", positions });
  }
  const parsed = compositeRulesSchema.safeParse({
    components,
    disqualifiedEarnPoints: input.disqualifiedEarnPoints,
    rounding: input.rounding,
    zeroFloor: input.zeroFloor,
    tiebreakers: input.tiebreakers,
  });
  if (!parsed.success) {
    throw new DomainError("The points rules are invalid: " + (parsed.error.issues[0]?.message ?? "invalid"), {
      positions: components.length === 0 ? ["Configure at least one way of earning points"] : [],
    });
  }
  return parsed.data;
}

/** Seasons/races using this system: changing it changes standings. */
async function usedByPublishedResults(tx: Tx, id: string) {
  return (
    (await tx.race.count({
      where: {
        resultsState: "PUBLISHED",
        OR: [{ pointsSystemOverrideId: id }, { season: { OR: [{ driverPointsSystemId: id }, { ownerPointsSystemId: id }] } }],
      },
    })) > 0
  );
}

export async function createPointsSystem(actor: Actor, input: FormInput) {
  const rules = rulesFromForm(input);
  return audited(actor, `Created points system ${input.name}`, async (tx, log) => {
    const slug = await resolveSlug(tx, "pointsSystem", input.slug, input.name);
    const row = await tx.pointsSystem.create({
      data: { slug, name: input.name, description: input.description, kind: "COMPOSITE", rules },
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
      const rulesChanged = JSON.stringify(normalizeRules(before.kind, before.rules)) !== JSON.stringify(rules);
      if (lockedUsers > 0 && rulesChanged) {
        throw new DomainError(
          `This points system is used by ${lockedUsers} locked season(s). Unlock them, or create a new points system instead of changing the rules.`,
        );
      }
      const slug = await resolveSlug(tx, "pointsSystem", input.slug ?? before.slug, input.name, id);
      const after = await tx.pointsSystem.update({
        where: { id },
        data: { slug, name: input.name, description: input.description, kind: "COMPOSITE", rules },
      });
      await rememberOldSlug(tx, "PointsSystem", id, before.slug, slug);
      await log.updated("PointsSystem", before, after);
      return after;
    },
    { reason, rebuildStats: (tx) => usedByPublishedResults(tx, id) },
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
