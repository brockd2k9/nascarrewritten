/** Pure rules of the 1987–1991 expansion loader (scripts/expansion-1987-1991-enter.ts). */

/** Why the universe rules out a real entry, or null. */
export function exclusion(date: string, year: number, driver: { deathDate: Date | null; retiredAfterYear: number | null } | undefined, team: { closedAfterYear: number | null } | undefined): string | null {
  if (driver?.deathDate && driver.deathDate.getTime() < new Date(`${date}T00:00:00Z`).getTime()) return `died in ${driver.deathDate.getUTCFullYear()} in this universe`;
  if (driver?.retiredAfterYear != null && driver.retiredAfterYear < year) return `retired after ${driver.retiredAfterYear} in this universe`;
  if (team?.closedAfterYear != null && team.closedAfterYear < year) return `the team closed after ${team.closedAfterYear} in this universe`;
  return null;
}


/**
 * Deaths the administrator stated as canon in the expansion request
 * (December 26, 2026), applied even where the person's record has no death
 * date yet, so the divergence always carries into the lineups.
 */
export const STATED_DEATHS: Record<string, { year: number; date: Date }> = {
  "lee-petty": { year: 1956, date: new Date("1956-12-31T00:00:00Z") },
  "kyle-petty": { year: 1983, date: new Date("1983-12-31T00:00:00Z") },
};

/** The universe death of a driver: the record's date, else a stated one. */
export function universeDeath(slug: string, deathDate: Date | null): Date | null {
  return deathDate ?? STATED_DEATHS[slug]?.date ?? null;
}

/**
 * The name recorded on a car entered with no driver yet: a seat the
 * administrator fills in the silly season (a SEAT change puts a driver in it).
 * The simulator leaves such a car out of the race.
 */
export const OPEN_SEAT = "(open seat)";

/** A car entered with no driver chosen. */
export const isOpenSeat = (e: { driverId: string | null; recordedDriverName: string | null }) => !e.driverId && e.recordedDriverName === OPEN_SEAT;
