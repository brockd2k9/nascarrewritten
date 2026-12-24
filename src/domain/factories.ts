import "server-only";
import type { Tx } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import { factoryState } from "@/simulation/factories";
import type { ChangeLog } from "./audit";

/**
 * A manufacturer's factory program entering or withdrawing in this universe
 * (approved proposals; the owner's request, 2026-12-22).
 */

async function stateOf(tx: Tx, manufacturerId: string, season: number) {
  const rows = await tx.manufacturerChange.findMany({ where: { manufacturerId }, select: { year: true, move: true } });
  if (rows.some((r) => r.year === season)) throw new DomainError(`A factory change for this make in ${season} is already approved.`);
  return factoryState(rows, season);
}

export async function enterFactory(tx: Tx, log: ChangeLog, manufacturerId: string, teamId: string | null, season: number, proposalId: string | null, reason: string | null) {
  const make = await tx.manufacturer.findUnique({ where: { id: manufacturerId } });
  if (!make) throw new DomainError("That manufacturer is no longer in the register.");
  if (make.lastYear != null && make.lastYear < season) throw new DomainError(`${make.name}'s years in the sport end with ${make.lastYear}.`);
  if (make.firstYear != null && make.firstYear > season) throw new DomainError(`${make.name}'s years in the sport begin in ${make.firstYear}.`);
  if ((await stateOf(tx, manufacturerId, season))?.move === "ENTER") throw new DomainError(`${make.name} already has a factory program in ${season} in this universe.`);
  const row = await tx.manufacturerChange.create({ data: { manufacturerId, year: season, move: "ENTER", teamId, proposalId, reason } });
  await log.created("ManufacturerChange", row);
  if (!teamId) return;
  const team = await tx.team.findUniqueOrThrow({ where: { id: teamId }, select: { name: true, closedAfterYear: true } });
  if (team.closedAfterYear != null && team.closedAfterYear < season) throw new DomainError(`${team.name} closed after ${team.closedAfterYear}.`);
  // The team's cars switch to the make in races still to be run.
  const entries = await tx.raceEntry.findMany({ where: { teamId, entryOutcome: { not: "WITHDRAWN" }, OR: [{ manufacturerId: null }, { manufacturerId: { not: manufacturerId } }], race: { season: { series: { isPremier: true }, year: { gte: season }, isLocked: false }, resultsState: { not: "PUBLISHED" } } } });
  for (const e of entries) {
    const after = await tx.raceEntry.update({ where: { id: e.id }, data: { manufacturerId, carModelId: null } });
    await log.updated("RaceEntry", e, after);
  }
}

export async function withdrawFactory(tx: Tx, log: ChangeLog, manufacturerId: string, season: number, proposalId: string | null, reason: string | null) {
  const make = await tx.manufacturer.findUnique({ where: { id: manufacturerId } });
  if (!make) throw new DomainError("That manufacturer is no longer in the register.");
  if ((await stateOf(tx, manufacturerId, season))?.move === "WITHDRAW") throw new DomainError(`${make.name} has already withdrawn by ${season} in this universe.`);
  const row = await tx.manufacturerChange.create({ data: { manufacturerId, year: season, move: "WITHDRAW", proposalId, reason } });
  await log.created("ManufacturerChange", row);
}

/**
 * A team's cars switch to another make from `season` (an approved proposal;
 * the owner's request, 2026-12-23): its entries in races still to be run,
 * with the car model the make's other cars in that race run, if one.
 */
export async function switchTeamMake(tx: Tx, log: ChangeLog, c: { season: number; teamId: string; fromManufacturerId: string | null; toManufacturerId: string }, proposalId: string | null, reason: string | null) {
  const [team, make] = await Promise.all([tx.team.findUnique({ where: { id: c.teamId } }), tx.manufacturer.findUnique({ where: { id: c.toManufacturerId } })]);
  if (!team) throw new DomainError("That team is no longer in the register.");
  if (!make) throw new DomainError("That manufacturer is no longer in the register.");
  if (team.closedAfterYear != null && team.closedAfterYear < c.season) throw new DomainError(`${team.name} closed after ${team.closedAfterYear}.`);
  if (make.lastYear != null && make.lastYear < c.season) throw new DomainError(`${make.name}'s years in the sport end with ${make.lastYear}.`);
  if (make.firstYear != null && make.firstYear > c.season) throw new DomainError(`${make.name}'s years in the sport begin in ${make.firstYear}.`);
  if (await tx.teamMakeSwitch.findUnique({ where: { teamId_year: { teamId: c.teamId, year: c.season } } })) throw new DomainError(`${team.name} already switches make for ${c.season}.`);
  const row = await tx.teamMakeSwitch.create({ data: { teamId: c.teamId, year: c.season, fromManufacturerId: c.fromManufacturerId, toManufacturerId: c.toManufacturerId, proposalId, reason } });
  await log.created("TeamMakeSwitch", row);
  const entries = await tx.raceEntry.findMany({
    where: { teamId: c.teamId, entryOutcome: { not: "WITHDRAWN" }, OR: [{ manufacturerId: null }, { manufacturerId: { not: c.toManufacturerId } }], race: { season: { series: { isPremier: true }, year: { gte: c.season }, isLocked: false }, resultsState: { not: "PUBLISHED" } } },
  });
  // The car model: the one the make's other cars in the race run most.
  const raceIds = [...new Set(entries.map((e) => e.raceId))];
  const others = raceIds.length ? await tx.raceEntry.findMany({ where: { raceId: { in: raceIds }, manufacturerId: c.toManufacturerId, carModelId: { not: null } }, select: { raceId: true, carModelId: true } }) : [];
  const modelFor = (raceId: string) => {
    const counts = new Map<string, number>();
    for (const o of others) if (o.raceId === raceId) counts.set(o.carModelId!, (counts.get(o.carModelId!) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
  };
  for (const e of entries) {
    const after = await tx.raceEntry.update({ where: { id: e.id }, data: { manufacturerId: c.toManufacturerId, carModelId: modelFor(e.raceId) } });
    await log.updated("RaceEntry", e, after);
  }
}
