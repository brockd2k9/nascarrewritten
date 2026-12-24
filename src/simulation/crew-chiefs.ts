/**
 * Crew chiefs in the simulator (the owner's request, 2026-12-22).
 *
 * Only real people. A crew chief joining, leaving or moving between teams is
 * a proposal; once approved it moves the team's preparation (setup and pit
 * work) a little, by the crew chief's rating from this universe's results.
 */

import register from "./data/crew-chiefs.json";

export interface StarterCrewChief {
  firstName: string;
  lastName: string;
  slug: string;
  /** First and last year as a Cup crew chief in real life, with any team (information only). */
  careerFrom: number;
  careerTo: number;
  /**
   * Each job once, from the year it began to the year it ended in real life;
   * only those begun by 1991. `cars` gives his car numbers by season, where
   * the source names them.
   */
  jobs: { team: string; startYear: number; endYear: number; source: string; cars: Record<string, string[]> }[];
}

/**
 * The starter list: each crew chief once, with the teams he worked for. Read
 * from Wikipedia's Cup season articles, the articles about the people, and
 * the NASCAR Hall of Fame. Added to the register as PROPOSED: the owner
 * checks each job before it is used, and a person not in the register is
 * added only when approved. How it was made: scripts/research/crew-chiefs.
 */
export const STARTER_CREW_CHIEFS = register as unknown as StarterCrewChief[];

export type StarterJob = Pick<StarterCrewChief, "firstName" | "lastName" | "slug"> & StarterCrewChief["jobs"][number];

/** The starter list job by job. */
export const starterJobs = (): StarterJob[] => STARTER_CREW_CHIEFS.flatMap(({ firstName, lastName, slug, jobs }) => jobs.map((j) => ({ firstName, lastName, slug, ...j })));

const active = (from: number, to: number | null, year: number) => from <= year && (to == null || to >= year);

export interface JobRow {
  id: string;
  personId: string | null;
  personSlug: string | null;
  teamId: string;
  startYear: number;
  endYear: number | null;
  proposalId: string | null;
}

/**
 * The jobs that happen in this universe (the owner's rule, 2026-12-24: a
 * career follows how the universe plays out). A job from real life is only
 * the default. It does not happen if, when it would begin, this universe has
 * put him with a team, or its own team has closed. Jobs this universe made,
 * and those the owner typed in, always stand.
 */
export function jobsInUniverse<T extends JobRow>(rows: T[], closedAfter: Map<string, number | null> = new Map()): T[] {
  return rows.filter((r) => {
    if (r.proposalId || !r.personSlug) return true;
    const closed = closedAfter.get(r.teamId);
    if (closed != null && closed < r.startYear) return false;
    return !rows.some((u) => u.proposalId && u.personId === r.personId && active(u.startYear, u.endYear, r.startYear));
  });
}

const CARS = new Map(starterJobs().flatMap((j) => Object.entries(j.cars).map(([year, cars]) => [`${j.slug}|${j.team}|${year}`, cars] as const)));

/** One car's result in a race already run. */
export interface RunCar { teamId: string; teamSlug: string; year: number; carNumber: string | null; finish: number }

/**
 * What each job came to in the seasons already run: record by season. When a
 * team had several crew chiefs in a season, one whose car is known gets that
 * car, and the others the cars nobody is known to have had (or all of them).
 */
export function jobRecords<T extends JobRow & { slug: string }>(jobs: T[], cars: RunCar[]): Map<string, Map<number, ChiefRecord>> {
  const byTeam = new Map<string, RunCar[]>();
  for (const c of cars) byTeam.set(`${c.teamId}|${c.year}`, [...(byTeam.get(`${c.teamId}|${c.year}`) ?? []), c]);
  const out = new Map<string, Map<number, ChiefRecord>>(jobs.map((j) => [j.id, new Map()]));
  for (const run of byTeam.values()) {
    const { teamId, teamSlug, year } = run[0]!;
    const there = jobs.filter((j) => j.teamId === teamId && active(j.startYear, j.endYear, year));
    const known = new Map(there.map((j) => [j.id, CARS.get(`${j.slug}|${teamSlug}|${year}`)]));
    const taken = new Set([...known.values()].flatMap((n) => n ?? []));
    const spare = run.filter((c) => !c.carNumber || !taken.has(c.carNumber));
    for (const j of there) {
      const own = known.get(j.id);
      const named = own ? run.filter((c) => c.carNumber && own.includes(c.carNumber)) : [];
      const his = there.length === 1 ? run : named.length ? named : spare.length ? spare : run;
      out.get(j.id)!.set(year, { starts: his.length, top5: his.filter((c) => c.finish <= 5).length, wins: his.filter((c) => c.finish === 1).length });
    }
  }
  return out;
}

/** The most a crew chief moves a team's preparation, up and down. */
export const CHIEF_MAX = 4;
export const CHIEF_MIN = -3;
/** Starts needed before a crew chief has a rating (fewer: 0). */
export const CHIEF_MIN_STARTS = 10;

export interface ChiefRecord { starts: number; top5: number; wins: number }

/** A crew chief's rating: preparation points, from the top-five share of the cars his teams ran in this universe. */
export function chiefRating(r: ChiefRecord | undefined): number {
  if (!r || r.starts < CHIEF_MIN_STARTS) return 0;
  const share = r.top5 / r.starts;
  return Math.max(CHIEF_MIN, Math.min(CHIEF_MAX, Math.round((share - 0.2) * 15)));
}

export interface TenureRow {
  personId: string;
  startYear: number;
  endYear: number | null;
  /** Made by an approved proposal in this universe. */
  joinedInUniverse: boolean;
  /** Ended in this universe: the year it ended in the register before (null = no end given). */
  endedInUniverse: boolean;
  realEndYear: number | null;
}

/**
 * How much a team's preparation moves in `year` from crew chief changes in
 * this universe: a crew chief who joined adds his rating; one who left before
 * the register says he did takes it away (for two seasons if the register
 * gives no end). Real pairings are already in the ratings.
 */
export function chiefPreparationDelta(rows: TenureRow[], ratings: Map<string, number>, year: number): number {
  let d = 0;
  for (const r of rows) {
    const rating = ratings.get(r.personId) ?? 0;
    if (!rating) continue;
    if (r.joinedInUniverse && active(r.startYear, r.endYear, year)) d += rating;
    if (r.endedInUniverse && r.endYear != null && r.endYear < year && !r.joinedInUniverse) {
      const realEnd = r.realEndYear ?? r.endYear + 2;
      if (year <= realEnd) d -= rating;
    }
  }
  return Math.max(-CHIEF_MAX - 2, Math.min(CHIEF_MAX + 2, d));
}

/** Chance a crew chief leaves a team after a season. */
export function chiefLeaveChance(o: { form: number; starts: number; regular: number; seasons: number }): number {
  if (o.starts < o.regular) return 0;
  if (o.form < 30) return 0.25;
  if (o.form < 40) return 0.12;
  return o.seasons >= 8 ? 0.04 : 0;
}
