import { db } from "@/lib/db";
import type { Universe } from "@/lib/universe";

/**
 * Who and what is active now (the administrator's request of December 28,
 * 2026): the drivers, teams, makes and tracks of the universe's current
 * season, in any series, against those that raced in an earlier season and
 * are not active now. The current season is the latest one the universe
 * clock has reached that has races; for drivers, teams and makes the latest
 * such season with entries.
 */
export interface ActiveSplit {
  /** The season "active" refers to, or null when nothing has raced yet. */
  year: number | null;
  active: Set<string>;
  /** Raced (or held a race) in a season up to the current one. */
  raced: Set<string>;
}

type Row = { id: string; year: number };

function split(rows: Row[]): ActiveSplit {
  const year = rows.reduce<number | null>((m, r) => (m == null || r.year > m ? r.year : m), null);
  return {
    year,
    active: new Set(rows.filter((r) => r.year === year).map((r) => r.id)),
    raced: new Set(rows.map((r) => r.id)),
  };
}

/** Each (subject, season) pair once, for seasons the clock has reached. */
async function entryYears(column: "driverId" | "teamId" | "manufacturerId", u: Universe): Promise<Row[]> {
  const col = {
    driverId: `e."driverId"`,
    teamId: `e."teamId"`,
    manufacturerId: `e."manufacturerId"`,
  }[column];
  return db.$queryRawUnsafe<Row[]>(
    `SELECT DISTINCT ${col} AS id, s.year FROM "RaceEntry" e JOIN "Race" r ON r.id = e."raceId" JOIN "Season" s ON s.id = r."seasonId"
     WHERE ${col} IS NOT NULL AND s.year <= $1`,
    u.currentYear,
  );
}

export const activeDrivers = async (u: Universe) => split(await entryYears("driverId", u));
export const activeTeams = async (u: Universe) => split(await entryYears("teamId", u));
export const activeMakes = async (u: Universe) => split(await entryYears("manufacturerId", u));
export async function activeTracks(u: Universe): Promise<ActiveSplit> {
  return split(await db.$queryRaw<Row[]>`SELECT DISTINCT r."trackId" AS id, s.year FROM "Race" r JOIN "Season" s ON s.id = r."seasonId" WHERE s.year <= ${u.currentYear}`);
}

/** Items in the active list and in the earlier one, in their order; anything that never raced is left out. */
export function splitList<T extends { id: string }>(items: T[], s: ActiveSplit): { active: T[]; former: T[] } {
  return {
    active: items.filter((i) => s.active.has(i.id)),
    former: items.filter((i) => s.raced.has(i.id) && !s.active.has(i.id)),
  };
}
