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
  /** First year as a Cup crew chief in real life: used only as the season he is old enough to be hired. */
  careerFrom: number;
  careerTo: number;
  /** Real jobs: research only. Nothing in the universe uses them. */
  jobs: { team: string; startYear: number; endYear: number; source: string }[];
}

/**
 * Real crew chiefs, each once. Real life gives only who they are and the
 * season from which they are around to be hired; which team hires them, and
 * when, is up to this universe (crew-chief-hiring.ts). How the list was made:
 * scripts/research/crew-chiefs.
 */
export const STARTER_CREW_CHIEFS: StarterCrewChief[] = register;

const active = (from: number, to: number | null, year: number) => from <= year && (to == null || to >= year);

export interface JobRow {
  id: string;
  teamId: string;
  startYear: number;
  endYear: number | null;
}

/**
 * The approved jobs as they happen in this universe: a job without an end
 * lasts until the team closes or enters no more cars. `lastYear` holds each
 * team's last season with a car, `closedAfter` its closure.
 */
export function jobsInUniverse<T extends JobRow>(rows: T[], lastYear: Map<string, number> = new Map(), closedAfter: Map<string, number | null> = new Map()): T[] {
  const lastSeason = Math.max(...lastYear.values());
  return rows.map((r) => {
    const last = lastYear.get(r.teamId) ?? Infinity;
    const teamEnd = Math.min(closedAfter.get(r.teamId) ?? Infinity, last < lastSeason ? last : Infinity);
    return teamEnd >= r.startYear && teamEnd < (r.endYear ?? Infinity) ? { ...r, endYear: teamEnd } : r;
  });
}

/** One car's result in a race already run. */
export interface RunCar { teamId: string; year: number; carNumber: string | null; finish: number }

/**
 * What each job came to in the seasons already run: record by season. Crew
 * chiefs of one team in the same season share out its car numbers.
 */
export function jobRecords(jobs: JobRow[], cars: RunCar[]): Map<string, Map<number, ChiefRecord>> {
  const byTeam = new Map<string, RunCar[]>();
  for (const c of cars) byTeam.set(`${c.teamId}|${c.year}`, [...(byTeam.get(`${c.teamId}|${c.year}`) ?? []), c]);
  const out = new Map<string, Map<number, ChiefRecord>>(jobs.map((j) => [j.id, new Map()]));
  for (const run of byTeam.values()) {
    const { teamId, year } = run[0]!;
    const there = jobs.filter((j) => j.teamId === teamId && active(j.startYear, j.endYear, year)).sort((a, b) => a.startYear - b.startYear || a.id.localeCompare(b.id));
    const starts = new Map<string, number>();
    for (const c of run) starts.set(c.carNumber ?? "", (starts.get(c.carNumber ?? "") ?? 0) + 1);
    const numbers = [...starts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n);
    for (const [i, j] of there.entries()) {
      const own = numbers.filter((_, k) => k % there.length === i);
      const his = own.length ? run.filter((c) => own.includes(c.carNumber ?? "")) : run;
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
