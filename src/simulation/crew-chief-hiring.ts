/**
 * Which team hires which crew chief, season by season, in this universe (the
 * owner's request, 2026-12-24: nobody has a team or a starting season from
 * real life). Crew chiefs are a pool of free people; teams with a car and no
 * crew chief hire from it, the teams that did best choosing first and
 * preferring those whose cars did well here. Poor seasons cost jobs. All of
 * it comes from this universe's results and the seed.
 *
 * Pairings already approved are fixed; only what is around them is worked out.
 */
import { chiefLeaveChance, chiefRating, type ChiefRecord } from "./crew-chiefs";
import { createRng } from "./rng";

/** A team's season: cars per race, share of the races entered, and its published results. */
export interface HiringTeamSeason { cars: number; share: number; starts: number; top5: number; wins: number; form: number }

export interface HiringChief {
  id: string;
  /** The first season he is old enough to be hired. It says nothing about where. */
  from: number;
  /** Year of death (null = alive). */
  died: number | null;
  /** Seasons in which he drives most races himself. */
  drives?: Set<number>;
}

export interface HiringJob { personId: string; teamId: string; startYear: number; endYear: number | null }

export interface HiringInput {
  seed: string;
  from: number;
  through: number;
  teams: Map<string, Map<number, HiringTeamSeason>>;
  closedAfter: Map<string, number | null>;
  chiefs: HiringChief[];
  /** Approved pairings. */
  jobs: HiringJob[];
  /** "person|team" pairings the owner turned down. */
  refused: Set<string>;
  /** People and teams with a move still waiting for the owner: left alone in the last season. */
  waiting: Set<string>;
}

/** A team must enter at least this share of a season's races to hire. */
const MIN_SHARE = 0.25;
/** Seasons without a team after which a crew chief is out of the sport. */
const MAX_IDLE = 8;

export function planHiring(input: HiringInput): HiringJob[] {
  const { from, through, teams, chiefs, jobs } = input;
  const plan: HiringJob[] = [];
  const open = new Map<string, HiringJob>();
  const people = new Map(chiefs.map((c) => [c.id, c]));
  const lastWorked = new Map<string, number>();
  const retired = new Set<string>();
  const records = new Map<string, Map<number, ChiefRecord>>();
  const inForce = (j: HiringJob, y: number) => j.startYear <= y && (j.endYear == null || j.endYear >= y);
  const season = (team: string, y: number) => ((input.closedAfter.get(team) ?? Infinity) < y ? undefined : teams.get(team)?.get(y));
  const ratingOf = (id: string, y: number) => {
    const sum = { starts: 0, top5: 0, wins: 0 };
    for (const [ry, r] of records.get(id) ?? []) if (ry >= y - 3 && ry < y) { sum.starts += r.starts; sum.top5 += r.top5; sum.wins += r.wins; }
    return chiefRating(sum);
  };

  for (let y = from; y <= through; y++) {
    const rng = createRng(`${input.seed}|hiring|${y}`);
    const left = new Map<string, string>();
    const leave = (id: string) => {
      const j = open.get(id)!;
      open.delete(id);
      left.set(id, j.teamId);
      if (j.startYear > y - 1) plan.splice(plan.indexOf(j), 1);
      else j.endYear = y - 1;
    };
    const fixed = jobs.filter((j) => inForce(j, y));
    const fixedAt = (team: string) => fixed.filter((j) => j.teamId === team).length;

    // Jobs that end: the team is gone, he died, he drives now, a poor season, a long career.
    for (const [id, j] of [...open].sort(([a], [b]) => a.localeCompare(b))) {
      const c = people.get(id)!;
      const before = season(j.teamId, y - 1);
      const age = y - c.from;
      const chance = before ? chiefLeaveChance({ form: before.form, starts: before.starts, regular: 10, seasons: y - j.startYear }) : 0;
      const quits = rng.chance(age >= 35 ? 0.25 : age >= 25 ? 0.08 : 0);
      if (quits) retired.add(id);
      if (quits || rng.chance(chance) || !season(j.teamId, y) || (c.died != null && c.died < y) || c.drives?.has(y) || fixed.some((f) => f.personId === id)) leave(id);
    }
    // No more crew chiefs than cars: the last to join goes.
    for (const team of new Set([...open.values()].map((j) => j.teamId))) {
      const mine = [...open].filter(([, j]) => j.teamId === team).sort(([, a], [, b]) => b.startYear - a.startYear);
      for (const [id] of mine.slice(0, Math.max(0, mine.length + fixedAt(team) - season(team, y)!.cars))) leave(id);
    }

    // Open places, the teams that did best first, each team's first car before anyone's second.
    const places = [...teams.keys()].sort().flatMap((team) => {
      const s = season(team, y);
      if (!s || s.share < MIN_SHARE || (y === through && input.waiting.has(team))) return [];
      const have = fixedAt(team) + [...open.values()].filter((j) => j.teamId === team).length;
      const pull = (season(team, y - 1)?.form ?? 40) + s.share * 10 + rng.normal() * 6;
      return Array.from({ length: Math.max(0, s.cars - have) }, (_, i) => ({ team, nth: have + i, pull }));
    });
    places.sort((a, b) => a.nth - b.nth || b.pull - a.pull);
    const free = chiefs
      .filter((c) => c.from <= y && (c.died == null || c.died >= y) && !c.drives?.has(y) && !retired.has(c.id) && !open.has(c.id) && !fixed.some((j) => j.personId === c.id) && y - (lastWorked.get(c.id) ?? Math.max(c.from, from) - 1) <= MAX_IDLE && !(y === through && input.waiting.has(c.id)))
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((c) => ({ id: c.id, appeal: ratingOf(c.id, y) + rng.normal() * 2 }))
      .sort((a, b) => b.appeal - a.appeal);
    for (const { team } of places) {
      const i = free.findIndex((c) => left.get(c.id) !== team && !input.refused.has(`${c.id}|${team}`));
      if (i < 0) continue;
      const [c] = free.splice(i, 1);
      const j: HiringJob = { personId: c!.id, teamId: team, startYear: y, endYear: null };
      plan.push(j);
      open.set(c!.id, j);
    }

    // What the season was for each: an equal share of the team's cars.
    const working = [...fixed, ...open.values()];
    for (const j of working) {
      lastWorked.set(j.personId, y);
      const s = teams.get(j.teamId)?.get(y);
      if (!s) continue;
      const n = working.filter((w) => w.teamId === j.teamId).length;
      const r = records.get(j.personId) ?? new Map<number, ChiefRecord>();
      records.set(j.personId, r.set(y, { starts: s.starts / n, top5: s.top5 / n, wins: s.wins / n }));
    }
  }
  // Someone with an approved job later on is only there until then.
  for (const [id, j] of open) {
    const next = Math.min(...jobs.filter((f) => f.personId === id && f.startYear > through).map((f) => f.startYear));
    if (Number.isFinite(next)) j.endYear = next - 1;
  }
  return plan;
}
