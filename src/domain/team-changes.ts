import "server-only";
import type { Tx } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import type { ChangeLog } from "./audit";
import { withdrawLater } from "./death";

/**
 * A team sold or closed in this universe (approved proposals; the owner's
 * request, 2026-12-22). Real later ownership changes and closing years stay
 * research until their season is approved.
 */

const endOf = (year: number) => new Date(Date.UTC(year, 11, 31));
const startOf = (year: number) => new Date(Date.UTC(year, 0, 1));

/** Ownerships of the team still running at the start of `season`. */
async function currentOwnerships(tx: Tx, teamId: string, season: number) {
  return tx.teamOwnership.findMany({
    where: { teamId, AND: [{ OR: [{ startDate: null }, { startDate: { lt: startOf(season) } }] }, { OR: [{ endDate: null }, { endDate: { gte: startOf(season) } }] }] },
  });
}

/** The team's owners sell it: their ownership ends with the season before `season`, the buyer's starts with `season`. */
export async function sellTeam(tx: Tx, log: ChangeLog, teamId: string, buyerId: string, season: number) {
  const team = await tx.team.findUniqueOrThrow({ where: { id: teamId } });
  if (team.closedAfterYear != null && team.closedAfterYear < season) throw new DomainError(`${team.name} closed after ${team.closedAfterYear}; it cannot be sold.`);
  const buyer = await tx.person.findUnique({ where: { id: buyerId } });
  if (!buyer) throw new DomainError("The buyer is no longer in the register.");
  if (buyer.deathDate && buyer.deathDate < startOf(season)) throw new DomainError(`${buyer.firstName} ${buyer.lastName} has died and cannot buy the team.`);
  const current = await currentOwnerships(tx, teamId, season);
  if (current.some((o) => o.personId === buyerId)) throw new DomainError(`${buyer.firstName} ${buyer.lastName} already owns ${team.name}.`);
  for (const o of current) {
    const after = await tx.teamOwnership.update({ where: { id: o.id }, data: { endDate: endOf(season - 1), endPrecision: "YEAR", notes: [o.notes, `Sold after the ${season - 1} season (in this universe).`].filter(Boolean).join("\n") } });
    await log.updated("TeamOwnership", o, after);
  }
  const row = await tx.teamOwnership.create({ data: { teamId, personId: buyerId, role: "PRINCIPAL", startDate: startOf(season), startPrecision: "YEAR", notes: `Bought the team for the ${season} season (in this universe).` } });
  await log.created("TeamOwnership", row);
  if (!buyer.roles.includes("OWNER")) {
    const after = await tx.person.update({ where: { id: buyerId }, data: { roles: [...buyer.roles, "OWNER"] } });
    await log.updated("Person", buyer, after);
  }
}

/** The team closes for good after the season before `season`: withdrawn from every later race still to be run. */
export async function closeTeam(tx: Tx, log: ChangeLog, teamId: string, season: number) {
  const team = await tx.team.findUniqueOrThrow({ where: { id: teamId } });
  if (team.closedAfterYear != null && team.closedAfterYear < season) throw new DomainError(`${team.name} already closed after ${team.closedAfterYear}.`);
  const after = await tx.team.update({ where: { id: teamId }, data: { closedAfterYear: season - 1 } });
  await log.updated("Team", team, after);
  for (const o of await currentOwnerships(tx, teamId, season)) {
    const oa = await tx.teamOwnership.update({ where: { id: o.id }, data: { endDate: endOf(season - 1), endPrecision: "YEAR" } });
    await log.updated("TeamOwnership", o, oa);
  }
  return withdrawLater(tx, log, { teamId }, { season: { year: { gte: season } } }, `Withdrawn: the team closed after the ${season - 1} season.`);
}

/** Refuse an entry for a team in a season after it closed. */
export async function assertTeamOpen(tx: Tx, raceId: string, teamId: string | null | undefined) {
  if (!teamId) return;
  const [race, team] = await Promise.all([
    tx.race.findUnique({ where: { id: raceId }, select: { name: true, season: { select: { year: true } } } }),
    tx.team.findUnique({ where: { id: teamId }, select: { name: true, closedAfterYear: true } }),
  ]);
  if (race && team?.closedAfterYear != null && race.season.year > team.closedAfterYear) throw new DomainError(`${team.name} closed after the ${team.closedAfterYear} season and cannot be entered in ${race.season.year} ${race.name}.`);
}
