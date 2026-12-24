import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { DomainError } from "@/lib/validation/form";
import { GRAND_NATIONAL_SLUG } from "@/lib/series";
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
 * Entries are refused for a race after a driver's recorded death. A driver
 * who retires in this universe (an approved proposal) leaves the same way.
 */

const dayAfter = (d: Date) => new Date(d.getTime() + 24 * 3600 * 1000);

/** Later races after a death: dated after the death, or undated in a later season. */
const laterRaces = (death: Date) => ({ OR: [{ date: { gte: dayAfter(death) } }, { date: null, season: { year: { gt: death.getUTCFullYear() } } }] });

type Removal = { withdrawn: number; published: { id: string; name: string; year: number }[] };

export async function removeFromLaterSeasons(tx: Tx, log: ChangeLog, personId: string): Promise<Removal> {
  const person = await tx.person.findUniqueOrThrow({ where: { id: personId }, select: { deathDate: true, deathDatePrecision: true } });
  if (!person.deathDate) return { withdrawn: 0, published: [] };
  const death = person.deathDate;
  const r = await withdrawLater(tx, log, { driverId: personId }, laterRaces(death), `Withdrawn: the driver died on ${formatPartialDate(death, person.deathDatePrecision)}.`);
  await endRelationships(tx, log, personId, death.getUTCFullYear());
  return r;
}

/**
 * A driver who retires after `afterYear` (an approved retirement in this
 * universe) is withdrawn from every later race still to be run, and their
 * relationships end with that season. Published later races are returned.
 */
export async function retireDriver(tx: Tx, log: ChangeLog, personId: string, afterYear: number): Promise<Removal> {
  const before = await tx.person.findUniqueOrThrow({ where: { id: personId } });
  if (before.deathDate && before.deathDate.getUTCFullYear() <= afterYear) throw new DomainError(`${before.firstName} ${before.lastName} has died; there is no retirement to record.`);
  if (before.retiredAfterYear != null && before.retiredAfterYear <= afterYear) throw new DomainError(`${before.firstName} ${before.lastName} already retired after ${before.retiredAfterYear}.`);
  const after = await tx.person.update({ where: { id: personId }, data: { retiredAfterYear: afterYear } });
  await log.updated("Person", before, after);
  const r = await withdrawLater(tx, log, { driverId: personId }, { season: { year: { gt: afterYear } } }, `Withdrawn: the driver retired after the ${afterYear} season.`);
  await endRelationships(tx, log, personId, afterYear);
  return r;
}

/** Withdraw the matching entries of later races whose results are not published; published ones are returned. */
export async function withdrawLater(tx: Tx, log: ChangeLog, who: Prisma.RaceEntryWhereInput, races: Prisma.RaceWhereInput, note: string): Promise<Removal> {
  const entries = await tx.raceEntry.findMany({
    where: { ...who, race: races },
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
    if (race.season.isLocked) throw new DomainError(`The ${race.season.year} season is locked, and it still has this entry in ${race.name}. Unlock it (with a reason) first.`);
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

  return { withdrawn, published: [...published.values()] };
}

/** Relationships end with the driver's last season. */
async function endRelationships(tx: Tx, log: ChangeLog, personId: string, year: number) {
  const rels = await tx.driverRelationship.findMany({ where: { startYear: { lte: year }, AND: [{ OR: [{ driverAId: personId }, { driverBId: personId }] }, { OR: [{ endYear: null }, { endYear: { gt: year } }] }] } });
  for (const r of rels) {
    const after = await tx.driverRelationship.update({ where: { id: r.id }, data: { endYear: year } });
    await log.updated("DriverRelationship", r, after);
  }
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
  const retired = await tx.person.findFirst({ where: { id: { in: ids }, retiredAfterYear: { lt: race.season.year } }, select: { firstName: true, lastName: true, retiredAfterYear: true } });
  if (retired) throw new DomainError(`${retired.firstName} ${retired.lastName} retired after the ${retired.retiredAfterYear} season and cannot be entered in ${race.season.year} ${race.name}.`);
}

// ── Entries withdrawn for a driver who is no longer in them ──

const LEFT = /^Withdrawn: the driver (?:died|retired)\b.*$/;

/**
 * An entry withdrawn because its driver died or retired, whose car another
 * driver now drives, races again: the reason no longer applies. Returns the
 * fields to write, or null when the entry should stay as it is.
 */
export function rejoinData(entry: { entryOutcome: string; notes: string | null }): { entryOutcome: "UNKNOWN"; notes: string | null } | null {
  if (entry.entryOutcome !== "WITHDRAWN") return null;
  const lines = (entry.notes ?? "").split("\n");
  const withdrawals = lines.filter((l) => l.startsWith("Withdrawn:"));
  if (!withdrawals.length || !LEFT.test(withdrawals[withdrawals.length - 1]!)) return null;
  const kept = lines.filter((l) => !LEFT.test(l)).join("\n").trim();
  return { entryOutcome: "UNKNOWN", notes: kept || null };
}

const restorableWhere = (year?: number): Prisma.RaceEntryWhereInput => ({
  entryOutcome: "WITHDRAWN",
  driverId: { not: null },
  notes: { contains: "Withdrawn: the driver " },
  race: { status: { not: "CANCELLED" }, season: { series: { OR: [{ isPremier: true }, { slug: GRAND_NATIONAL_SLUG }] }, ...(year ? { year } : {}) } },
});

/**
 * Entries still withdrawn for a driver who died or retired although the driver
 * now in them can race (a driver seated in such a car before this was fixed,
 * 2026-12-24, stayed withdrawn and was never simulated).
 */
export async function wronglyWithdrawn(client: Tx | Prisma.TransactionClient, year?: number) {
  const rows = await client.raceEntry.findMany({
    where: restorableWhere(year),
    select: {
      id: true, entryOutcome: true, notes: true, carNumber: true,
      driver: { select: { id: true, firstName: true, lastName: true, deathDate: true, retiredAfterYear: true } },
      team: { select: { name: true } },
      race: { select: { id: true, name: true, date: true, resultsState: true, season: { select: { year: true, isLocked: true } } } },
    },
  });
  return rows.filter((e) => {
    if (!rejoinData(e) || !e.driver) return false;
    const year = e.race.season.year;
    const dead = e.driver.deathDate && (e.race.date ? e.race.date > e.driver.deathDate : year > e.driver.deathDate.getUTCFullYear());
    const retired = e.driver.retiredAfterYear != null && e.driver.retiredAfterYear < year;
    return !dead && !retired;
  });
}
