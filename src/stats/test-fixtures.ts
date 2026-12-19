/**
 * TEST DATA ONLY. Builders for hand-verified engine fixtures. Every name here
 * is a placeholder ("Driver A", "Track X") — none of it is NASCAR Rewritten
 * history, and nothing imports this outside *.test.ts files.
 */
import type { PointsRules } from "./rules";
import type { AdjustmentInput, EngineInput, EntryInput, Outcome, RaceInput, SeasonInput } from "./types";

export const LATFORD_LIKE: PointsRules = {
  // 175 for a win, -5 to 6th, -4 to 11th, -3 thereafter (enough for small fields).
  components: [
    { type: "POSITION_TABLE", positions: [175, 170, 165, 160, 155, 150, 146, 142, 138, 134, 130, 127, 124, 121, 118], beyondTable: 0 },
    { type: "LED_LAP_BONUS", points: 5 },
    { type: "MOST_LAPS_LED_BONUS", points: 5 },
  ],
  disqualifiedEarnPoints: false,
  rounding: "NONE",
  zeroFloor: "NONE",
  minimumDistanceForPoints: 0,
  tiebreakers: ["MOST_WINS", "BEST_FINISH_COUNTBACK"],
};

export const SIMPLE_TABLE: PointsRules = {
  components: [{ type: "POSITION_TABLE", positions: [10, 8, 6, 4, 2], beyondTable: 1 }],
  disqualifiedEarnPoints: false,
  rounding: "NONE",
  zeroFloor: "NONE",
  minimumDistanceForPoints: 0,
  tiebreakers: ["MOST_WINS", "BEST_FINISH_COUNTBACK"],
};

export function season(id: string, year: number, rules: PointsRules | null = SIMPLE_TABLE, extra: Partial<SeasonInput> = {}): SeasonInput {
  return { id, year, seriesId: "cup", complete: true, driverRules: rules, ownerRules: null, adjustments: [], ...extra };
}

let seq = 0;
export function race(id: string, seasonId: string, round: number | null, extra: Partial<RaceInput> = {}): RaceInput {
  return {
    id,
    seasonId,
    round,
    sequence: round ?? 100 + ++seq,
    trackId: "track-x",
    layoutId: "layout-x1",
    status: "COMPLETED",
    published: true,
    countsForPoints: round !== null,
    countsForWins: true,
    countsForStats: true,
    pointsRulesOverride: null,
    scheduledLaps: 100,
    actualLaps: 100,
    scheduledDistanceMiles: 100,
    actualDistanceMiles: 100,
    cautions: null,
    cautionLaps: null,
    leadChanges: null,
    leaders: null,
    marginLaps: null,
    marginSeconds: null,
    averageSpeedMph: null,
    weatherOutcome: null,
    weatherDelayCount: null,
    weatherDelayMinutes: null,
    delays: [],
    cautionDetails: [],
    redFlagDetails: [],
    leadSegments: [],
    poleEntryId: null,
    poleNotAwarded: false,
    poleMethod: "QUALIFYING",
    mostLapsLedEntryId: null,
    lapLeadersComplete: false,
    fastestLap: null,
    dataStatus: {},
    ...extra,
  };
}

/**
 * Finishing order shorthand: entries(raceId, ["a", "b", "c"]) gives a 1st, b
 * 2nd... all FINISHED, starting in the same order, 100 laps, car = driver,
 * team = "team-" + driver. Override per driver with `over`.
 */
export function entries(raceId: string, order: string[], over: Record<string, Partial<EntryInput>> = {}): EntryInput[] {
  return order.map((d, i) => ({
    id: `${raceId}:${d}`,
    raceId,
    driverId: d,
    teamId: `team-${d}`,
    carNumber: d,
    manufacturerId: "make-1",
    outcome: "FINISHED" as Outcome,
    qualifyingPosition: i + 1,
    qualifyingSpeedMph: null,
    startPosition: i + 1,
    finishPosition: i + 1,
    lapsCompleted: 100,
    lapsLed: null,
    prizeMoney: null,
    pointsEligible: true,
    ...over[d],
  }));
}

export function nonStarter(raceId: string, driver: string, outcome: Outcome, extra: Partial<EntryInput> = {}): EntryInput {
  return {
    id: `${raceId}:${driver}`,
    raceId,
    driverId: driver,
    teamId: `team-${driver}`,
    carNumber: driver,
    manufacturerId: "make-1",
    outcome,
    qualifyingPosition: null,
    qualifyingSpeedMph: null,
    startPosition: null,
    finishPosition: null,
    lapsCompleted: null,
    lapsLed: null,
    prizeMoney: null,
    pointsEligible: true,
    ...extra,
  };
}

export function adjustment(a: Partial<AdjustmentInput> & Pick<AdjustmentInput, "delta">): AdjustmentInput {
  return { id: `adj-${++seq}`, championship: "DRIVER", personId: null, teamId: null, carNumber: null, raceId: null, reason: "Test adjustment", ...a };
}

export function input(seasons: SeasonInput[], races: RaceInput[], ents: EntryInput[]): EngineInput {
  return { seriesId: "cup", seasons, races, entries: ents };
}
