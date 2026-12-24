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
  /** Each job once, from the year it began to the year it ended; only those begun by 1991. */
  jobs: { team: string; startYear: number; endYear: number; source: string }[];
}

/**
 * The starter list: each crew chief once, with the teams he worked for. Read
 * from Wikipedia's Cup season articles, the articles about the people, and
 * the NASCAR Hall of Fame. Added to the register as PROPOSED: the owner
 * checks each job before it is used, and a person not in the register is
 * added only when approved. How it was made: scripts/research/crew-chiefs.
 */
export const STARTER_CREW_CHIEFS: StarterCrewChief[] = register;

export type StarterJob = Pick<StarterCrewChief, "firstName" | "lastName" | "slug"> & StarterCrewChief["jobs"][number];

/** The starter list job by job. */
export const starterJobs = (): StarterJob[] => STARTER_CREW_CHIEFS.flatMap(({ firstName, lastName, slug, jobs }) => jobs.map((j) => ({ firstName, lastName, slug, ...j })));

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

const active = (from: number, to: number | null, year: number) => from <= year && (to == null || to >= year);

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
