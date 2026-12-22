import "server-only";
import type { Tx } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { DomainError } from "@/lib/validation/form";
import type { ChangeLog } from "./audit";

/**
 * A driver who has died takes no further part in the universe (the owner's
 * rule, 2026-12-22). When a death is recorded:
 *
 * - every entry of the driver in a later race whose results are not
 *   published is withdrawn (kept, with a note, so the lineup's history is
 *   visible), in this and every later season;
 * - the driver's relationships end with the season of the death;
 * - later races whose results are already published are not changed: they
 *   are returned so they can be simulated again.
 *
 * Entries are refused for a race after a driver's recorded death.
 */

const dayAfter = (d: Date) => new Date(d.getTime() + 24 * 3600 * 1000);

/** Later races after a death: dated after the death, or undated in a later season. */
const laterRaces = (death: Date) => ({ OR: [{ date: { gte: dayAfter(death) } }, { date: null, season: { year: { gt: death.getUTCFullYear() } } }] });

export async function removeFromLaterSeasons(tx: Tx, log: ChangeLog, personId: string): Promise<{ withdrawn: number; published: { id: string; name: string; year: number }[] }> {
  const person = await tx.person.findUniqueOrThrow({ where: { id: personId }, select: { deathDate: true, deathDatePrecision: true } });
  if (!person.deathDate) return { withdrawn: 0, published: [] };
  const death = person.deathDate;
  const note = `Withdrawn: the driver died on ${formatPartialDate(death, person.deathDatePrecision)}.`;
  const entries = await tx.raceEntry.findMany({
    where: { driverId: personId, race: laterRaces(death) },
    include: { race: { select: { id: true, name: true, resultsState: true, season: { select: { year: true, isLocked: true } } } } },
  });
  let withdrawn = 0;
  const published = new Map<string, { id: string; name: string; year: number }>();
  for (const e of entries) {
    const { race, ...before } = e;
    if (race.resultsState === "PUBLISHED") {
      published.set(race.id, { id: race.id, name: race.name, year: race.season.year });
      continue;
    }
    if (before.entryOutcome === "WITHDRAWN") continue;
    if (race.season.isLocked) throw new DomainError(`The ${race.season.year} season is locked, and it still lists the driver for ${race.name}. Unlock it (with a reason) first.`);
    const after = await tx.raceEntry.update({
      where: { id: before.id },
      data: {
        entryOutcome: "WITHDRAWN",
        qualifyingPosition: null,
        qualifyingSpeedMph: null,
        qualifyingTimeSec: null,
        startPosition: null,
        finishPosition: null,
        lapsCompleted: null,
        lapsLed: null,
        intervalSeconds: null,
        ledLap: null,
        finishStatusText: null,
        finishStatusCategory: null,
        notes: before.notes ? `${before.notes}\n${note}` : note,
      },
    });
    await log.updated("RaceEntry", before, after);
    withdrawn++;
  }

  // Relationships end with the season of the death.
  const year = death.getUTCFullYear();
  const rels = await tx.driverRelationship.findMany({ where: { startYear: { lte: year }, AND: [{ OR: [{ driverAId: personId }, { driverBId: personId }] }, { OR: [{ endYear: null }, { endYear: { gt: year } }] }] } });
  for (const r of rels) {
    const after = await tx.driverRelationship.update({ where: { id: r.id }, data: { endYear: year } });
    await log.updated("DriverRelationship", r, after);
  }
  return { withdrawn, published: [...published.values()] };
}

/** Refuse an entry for a driver in a race after the driver's recorded death. */
export async function assertAliveFor(tx: Tx, raceId: string, driverIds: (string | null | undefined)[]) {
  const ids = [...new Set(driverIds.filter((x): x is string => !!x))];
  if (!ids.length) return;
  const race = await tx.race.findUnique({ where: { id: raceId }, select: { name: true, date: true, season: { select: { year: true } } } });
  if (!race) return;
  const dead = await tx.person.findMany({ where: { id: { in: ids }, deathDate: { not: null } }, select: { firstName: true, lastName: true, deathDate: true, deathDatePrecision: true } });
  for (const p of dead) {
    const after = race.date ? race.date > p.deathDate! : race.season.year > p.deathDate!.getUTCFullYear();
    if (after) throw new DomainError(`${p.firstName} ${p.lastName} died on ${formatPartialDate(p.deathDate!, p.deathDatePrecision)}, before ${race.season.year} ${race.name}, and cannot be entered.`);
  }
}
