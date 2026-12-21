import { computeAll } from "@/stats/engine";
import type { PointsRules } from "@/stats/rules";
import type { EngineInput, EntryInput, Issue, RaceInput, StandingsRowOut } from "@/stats/types";
import type { RaceSimResult } from "./types";

/**
 * Bridge to the archive's statistics engine. Simulated races are converted
 * into the engine's own plain input and scored by `computeAll` — the same
 * function that scores the archive — entirely in memory. Nothing is written
 * anywhere: simulated results never become statistics.
 */

const SIM_SEASON = "sim-season";
const SIM_SERIES = "sim-series";

export interface ScoredSeason {
  /** Standings after every round (drivers and owners). */
  standings: StandingsRowOut[];
  /** Validation issues per race key, from the engine's own race checks. */
  issues: Record<string, Issue[]>;
}

export function entryId(raceKey: string, carKey: string) {
  return `${raceKey}::${carKey}`;
}

function toRaceInput(r: RaceSimResult, lengthMiles: number | null, round: number | null): RaceInput {
  return {
    id: r.key,
    seasonId: SIM_SEASON,
    round,
    sequence: r.index + 1,
    trackId: "sim-track",
    layoutId: null,
    status: "COMPLETED",
    published: true,
    countsForPoints: round !== null,
    countsForWins: true,
    countsForStats: true,
    pointsRulesOverride: null,
    scheduledLaps: r.scheduledLaps,
    actualLaps: r.actualLaps,
    scheduledDistanceMiles: lengthMiles != null ? Number((lengthMiles * r.scheduledLaps).toFixed(2)) : null,
    actualDistanceMiles: lengthMiles != null ? Number((lengthMiles * r.actualLaps).toFixed(2)) : null,
    cautions: r.cautions,
    cautionLaps: r.cautionLaps,
    leadChanges: r.leadChanges,
    leaders: r.leaders,
    marginLaps: null,
    marginSeconds: null,
    averageSpeedMph: null,
    weatherOutcome: r.shortened ? "SHORTENED" : null,
    weatherDelayCount: null,
    weatherDelayMinutes: null,
    delays: [],
    cautionDetails: [],
    redFlagDetails: [],
    leadSegments: r.lapLeaders.map((l) => ({ entryId: entryId(r.key, l.key), fromLap: l.fromLap, toLap: l.toLap })),
    poleEntryId: r.poleKey ? entryId(r.key, r.poleKey) : null,
    poleNotAwarded: false,
    poleMethod: r.poleMethod,
    mostLapsLedEntryId: null,
    lapLeadersComplete: true,
    fastestLap: null,
    dataStatus: { RESULTS: "PROVISIONAL", LAPS_LED: "PROVISIONAL", CAUTIONS: "PROVISIONAL" },
  };
}

function toEntries(r: RaceSimResult): EntryInput[] {
  return r.results.map((c) => ({
    id: entryId(r.key, c.key),
    raceId: r.key,
    driverId: c.personId ?? `unresolved:${c.key}`,
    teamId: c.teamId,
    carNumber: c.carNumber,
    manufacturerId: c.manufacturerId,
    outcome: c.outcome,
    qualifyingPosition: c.qualifyingPosition,
    qualifyingSpeedMph: null,
    startPosition: c.startPosition,
    finishPosition: c.finishPosition,
    lapsCompleted: c.lapsCompleted,
    lapsLed: c.outcome === "DID_NOT_QUALIFY" ? null : c.lapsLed,
    ledLap: c.outcome === "DID_NOT_QUALIFY" ? null : c.lapsLed > 0,
    prizeMoney: null,
    pointsEligible: true,
  }));
}

/**
 * Score simulated races with the archive's points engine. Fills each car's
 * driverPoints/ownerPoints in place and returns the standings. `complete`
 * marks the season finished (champions are only credited then).
 */
export function scoreSimulatedRaces(
  races: { result: RaceSimResult; lengthMiles: number | null; round: number | null }[],
  rules: { driver: PointsRules | null; owner: PointsRules | null },
  year: number,
  complete: boolean,
): ScoredSeason {
  const input: EngineInput = {
    seriesId: SIM_SERIES,
    seasons: [{ id: SIM_SEASON, year, seriesId: SIM_SERIES, complete, driverRules: rules.driver, ownerRules: rules.owner, adjustments: [] }],
    races: races.map((r) => toRaceInput(r.result, r.lengthMiles, r.round)),
    entries: races.flatMap((r) => toEntries(r.result)),
  };
  const out = computeAll(input);
  const byEntry = new Map(out.entryStats.map((e) => [e.entryId, e]));
  for (const { result } of races) {
    for (const c of result.results) {
      const st = byEntry.get(entryId(result.key, c.key));
      c.driverPoints = st?.driverPoints ?? null;
      c.ownerPoints = st?.ownerPoints ?? null;
    }
  }
  const issues: Record<string, Issue[]> = {};
  for (const rs of out.raceStats) issues[rs.raceId] = rs.issues;
  return { standings: out.standings, issues };
}
