import type { Tiebreaker } from "@/lib/validation/points";
import { TIEBREAKER_LABELS } from "@/lib/validation/points";
import { cents } from "./rules";
import type { AdjustmentInput, StandingsRowOut } from "./types";

/**
 * Championship standings, replayed round by round. Points come only from
 * calculated race points plus documented PointsAdjustments — there is no
 * manual override anywhere.
 *
 * Ordering: points (desc), then the season's configured tiebreakers in
 * order. Subjects still equal after every tiebreaker share the position
 * (competition ranking: 1, 2, 2, 4) and are flagged `tied`. A tie for
 * first is never a shared title: it is flagged (TITLE_TIE), no championship
 * is awarded, and the canon continuity check blocks approval until the
 * administrator rules.
 *
 * Adjustments linked to a race apply from that race's round onward;
 * adjustments without a race apply to the final standings only.
 */

export const TITLE_TIE = "Championship tied after all tiebreakers — administrator ruling required";

export interface StandingsEntry {
  subjectKey: string;
  driverId: string | null;
  teamId: string | null;
  carNumber: string | null;
  /** null = unknown points for this start. */
  points: number | null;
  /** Confirmed plus possible points (S10); null when points is null. */
  maxPoints?: number | null;
  isWin: boolean;
  isPole: boolean;
  isTop5: boolean;
  isTop10: boolean;
  isDnf: boolean;
  lapsLed: number | null;
  finishPosition: number | null;
}

export interface StandingsRound {
  round: number;
  raceId: string;
  entries: StandingsEntry[];
}

interface Acc {
  subjectKey: string;
  driverId: string | null;
  teamId: string | null;
  carNumber: string | null;
  points: number;
  maxPoints: number;
  unknownPointsRaces: number;
  starts: number;
  wins: number;
  poles: number;
  top5: number;
  top10: number;
  dnf: number;
  lapsLed: number;
  finishes: number[]; // finishes[p] = count of p-th place finishes
}

function criterion(t: Tiebreaker, a: Acc, b: Acc): number {
  switch (t) {
    case "MOST_WINS":
      return b.wins - a.wins;
    case "MOST_TOP5":
      return b.top5 - a.top5;
    case "MOST_TOP10":
      return b.top10 - a.top10;
    case "MOST_POLES":
      return b.poles - a.poles;
    case "MOST_LAPS_LED":
      return b.lapsLed - a.lapsLed;
    case "BEST_FINISH_COUNTBACK": {
      const n = Math.max(a.finishes.length, b.finishes.length);
      for (let p = 1; p < n; p++) {
        const d = (b.finishes[p] ?? 0) - (a.finishes[p] ?? 0);
        if (d !== 0) return d;
      }
      return 0;
    }
  }
}

/** Which tiebreaker separated a and b (null if points differ or nothing did). */
function decidingTiebreaker(tiebreakers: Tiebreaker[], a: Acc, b: Acc): Tiebreaker | null {
  if (a.points !== b.points) return null;
  for (const t of tiebreakers) if (criterion(t, a, b) !== 0) return t;
  return null;
}

export function compareStandings(tiebreakers: Tiebreaker[], a: Acc, b: Acc): number {
  if (a.points !== b.points) return b.points - a.points;
  for (const t of tiebreakers) {
    const d = criterion(t, a, b);
    if (d !== 0) return d;
  }
  return 0;
}

export function computeStandings(args: {
  seasonId: string;
  championship: "DRIVER" | "OWNER";
  rounds: StandingsRound[];
  adjustments: AdjustmentInput[];
  tiebreakers: Tiebreaker[];
  /** See PointsRules.zeroFloor. Default NONE. */
  zeroFloor?: "NONE" | "RUNNING" | "FINAL";
  subjectOf: (a: AdjustmentInput) => { subjectKey: string; driverId: string | null; teamId: string | null; carNumber: string | null } | null;
}): StandingsRowOut[] {
  const { rounds, tiebreakers } = args;
  const floor = args.zeroFloor ?? "NONE";
  const accs = new Map<string, Acc>();
  const get = (k: { subjectKey: string; driverId: string | null; teamId: string | null; carNumber: string | null }) => {
    let a = accs.get(k.subjectKey);
    if (!a) {
      a = { ...k, points: 0, maxPoints: 0, unknownPointsRaces: 0, starts: 0, wins: 0, poles: 0, top5: 0, top10: 0, dnf: 0, lapsLed: 0, finishes: [] };
      accs.set(k.subjectKey, a);
    }
    return a;
  };
  const raceIds = new Set(rounds.map((r) => r.raceId));
  const byRace = new Map<string, AdjustmentInput[]>();
  const finalOnly: AdjustmentInput[] = [];
  for (const adj of args.adjustments) {
    if (adj.raceId && raceIds.has(adj.raceId)) byRace.set(adj.raceId, [...(byRace.get(adj.raceId) ?? []), adj]);
    else finalOnly.push(adj);
  }
  const applyAdj = (adj: AdjustmentInput) => {
    const s = args.subjectOf(adj);
    if (!s) return;
    const a = get(s);
    a.points = cents(a.points + adj.delta);
    a.maxPoints = cents(a.maxPoints + adj.delta);
    if (floor === "RUNNING" && a.points < 0) a.points = 0;
    if (floor === "RUNNING" && a.maxPoints < 0) a.maxPoints = 0;
  };
  // FINAL: rank and display max(0, total) while the true total keeps counting.
  const shown = (a: Acc) => (floor === "FINAL" ? Math.max(0, a.points) : a.points);
  const view = (a: Acc): Acc => (floor === "FINAL" ? { ...a, points: shown(a), maxPoints: Math.max(0, a.maxPoints) } : a);

  const out: StandingsRowOut[] = [];
  let prevPositions = new Map<string, number>();
  const ordered = [...rounds].sort((a, b) => a.round - b.round);
  ordered.forEach((r, idx) => {
    for (const e of r.entries) {
      const a = get(e);
      a.starts++;
      if (e.points === null) a.unknownPointsRaces++;
      else {
        a.points = cents(a.points + e.points);
        a.maxPoints = cents(a.maxPoints + (e.maxPoints ?? e.points));
      }
      if (e.isWin) a.wins++;
      if (e.isPole) a.poles++;
      if (e.isTop5) a.top5++;
      if (e.isTop10) a.top10++;
      if (e.isDnf) a.dnf++;
      a.lapsLed += e.lapsLed ?? 0;
      if (e.finishPosition !== null) a.finishes[e.finishPosition] = (a.finishes[e.finishPosition] ?? 0) + 1;
    }
    for (const adj of byRace.get(r.raceId) ?? []) applyAdj(adj);
    const isFinal = idx === ordered.length - 1;
    if (isFinal) for (const adj of finalOnly) applyAdj(adj);

    const list = [...accs.values()].map(view).sort((a, b) => compareStandings(tiebreakers, a, b) || a.subjectKey.localeCompare(b.subjectKey));
    const leader = list[0]?.points ?? 0;
    const positions = new Map<string, number>();
    list.forEach((a, i) => {
      const prev = list[i - 1];
      const position = prev && compareStandings(tiebreakers, prev, a) === 0 ? positions.get(prev.subjectKey)! : i + 1;
      positions.set(a.subjectKey, position);
    });
    list.forEach((a, i) => {
      const position = positions.get(a.subjectKey)!;
      const tied = list.some((o) => o !== a && positions.get(o.subjectKey) === position);
      const neighbour = [list[i - 1], list[i + 1]].find((o) => o && o.points === a.points);
      const t = neighbour ? decidingTiebreaker(tiebreakers, a, neighbour) : null;
      const prev = prevPositions.get(a.subjectKey);
      out.push({
        seasonId: args.seasonId,
        championship: args.championship,
        round: r.round,
        raceId: r.raceId,
        position,
        subjectKey: a.subjectKey,
        driverId: a.driverId,
        teamId: a.teamId,
        carNumber: a.carNumber,
        points: a.points,
        maxPoints: Math.max(a.points, a.maxPoints),
        unknownPointsRaces: a.unknownPointsRaces,
        starts: a.starts,
        wins: a.wins,
        poles: a.poles,
        top5: a.top5,
        top10: a.top10,
        dnf: a.dnf,
        lapsLed: a.lapsLed,
        behind: cents(leader - a.points),
        change: prev === undefined ? null : prev - position,
        tied,
        isFinal,
        // The title cannot be shared (S1): a tie for first that survives
        // every tiebreaker is flagged for an administrator ruling.
        tiebreak: tied && position === 1 ? TITLE_TIE : tied ? "Tied after all tiebreakers" : t ? `Tie on points broken by: ${TIEBREAKER_LABELS[t]}` : null,
      });
    });
    prevPositions = positions;
  });
  return out;
}
