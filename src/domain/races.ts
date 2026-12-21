import "server-only";
import type { z } from "zod";
import { db, type Tx } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import type { raceSchema } from "@/lib/validation/entities";
import { audited, type Actor } from "./audit";
import { rememberOldSlug, resolveSlug } from "./crud";
import { removeRace } from "./removal";
import { assertSeasonWritable } from "./seasons";

type RaceInput = z.infer<typeof raceSchema>;

async function raceData(tx: Tx, input: RaceInput) {
  if (input.layoutId) {
    const layout = await tx.trackLayout.findUnique({ where: { id: input.layoutId }, select: { trackId: true } });
    if (!layout || layout.trackId !== input.trackId) {
      throw new DomainError("The selected layout does not belong to the selected track.", { layoutId: ["Choose a layout of this track"] });
    }
  }
  if (input.type !== "POINTS" && input.countsForPoints) {
    throw new DomainError("Only points races can count toward the championship.", { countsForPoints: ["Uncheck, or set type to Points race"] });
  }
  const { when, duration, slug: _slug, ...rest } = input;
  void _slug;
  return {
    ...rest,
    date: when?.date ?? null,
    datePrecision: when?.precision ?? "UNKNOWN",
    durationSeconds: duration,
  } as const;
}

export async function createRace(actor: Actor, input: RaceInput) {
  return audited(actor, `Created race ${input.name}`, async (tx, log) => {
    await assertSeasonWritable(tx, input.seasonId);
    const data = await raceData(tx, input);
    const slug = await resolveSlug(tx, "race", input.slug, input.name, undefined, { seasonId: input.seasonId });
    const row = await tx.race.create({ data: { ...data, slug } });
    await log.created("Race", row);
    return row;
  });
}

/** Published results and cancelled races feed the statistics engine. */
const statsRelevant = (r: { resultsState: string; status: string }) => r.resultsState === "PUBLISHED" || r.status === "CANCELLED";

export async function updateRace(actor: Actor, id: string, input: RaceInput, reason?: string | null) {
  let affectsStats = false;
  return audited(
    actor,
    `Updated race ${input.name}`,
    async (tx, log) => {
      const before = await tx.race.findUniqueOrThrow({ where: { id } });
      await assertSeasonWritable(tx, before.seasonId);
      if (input.seasonId !== before.seasonId) await assertSeasonWritable(tx, input.seasonId);
      const data = await raceData(tx, input);
      const slug = await resolveSlug(tx, "race", input.slug ?? before.slug, input.name, id, { seasonId: input.seasonId });
      const after = await tx.race.update({ where: { id }, data: { ...data, slug } });
      // Race slugs are unique per season, so redirects are keyed "seasonId:slug".
      await rememberOldSlug(tx, "Race", id, `${before.seasonId}:${before.slug}`, `${input.seasonId}:${slug}`);
      await log.updated("Race", before, after);
      affectsStats = statsRelevant(before) || statsRelevant(after);
      if (before.resultsState === "PUBLISHED" && !reason)
        throw new DomainError("This race's results are published. Give a reason for the change.", { _reason: ["Explain what is being corrected and why"] });
      if (before.resultsState === "PUBLISHED" && after.status !== "COMPLETED")
        throw new DomainError("A race with published results must stay completed. Withdraw the results first.", { status: ["Withdraw the results first"] });
      return after;
    },
    { reason, rebuildStats: async () => affectsStats },
  );
}

/** Deletes the race and its results. Recaps and timeline events are kept, unattached (see removal.ts). */
export async function deleteRace(actor: Actor, id: string) {
  const race = await db.race.findUnique({ where: { id }, select: { name: true, season: { select: { year: true } } } });
  if (!race) throw new DomainError("The race no longer exists. It may have been deleted.");
  let affectsStats = false;
  return audited(
    actor,
    `Deleted race ${race.season.year} ${race.name} and its results`,
    async (tx, log) => {
      const before = await tx.race.findUniqueOrThrow({ where: { id }, include: { _count: { select: { pointsAdjustments: true } } } });
      await assertSeasonWritable(tx, before.seasonId);
      affectsStats = statsRelevant(before) || before._count.pointsAdjustments > 0;
      await removeRace(tx, log, id);
    },
    { rebuildStats: async () => affectsStats },
  );
}
