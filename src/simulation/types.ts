import type { ResolvedRating } from "./attributes";
import type { ResolvedEra } from "./era";
import type { EffectiveRelationship } from "./relationships";

/**
 * Engine input and output. Plain data only, so a run can be stored as JSON
 * and replayed later with the same seed and model version.
 */

/** Bump whenever a change would make the same seed and inputs give a different result. */
export const MODEL_VERSION = "sim-1.4.0";

export type Surface = "DIRT" | "PAVED" | "ROAD" | "SAND" | "MIXED" | "UNKNOWN";
export type Precipitation = "NONE" | "LIGHT" | "HEAVY";

/** Race conditions. null = unknown; the engine records what it assumed instead. */
export interface RaceConditions {
  temperatureF: number | null;
  precipitation: Precipitation | null;
  trackCondition: "DRY" | "DUSTY" | "DAMP" | "WET" | null;
  visibility: "GOOD" | "REDUCED" | "POOR" | null;
  wind: "CALM" | "BREEZY" | "WINDY" | null;
}

export interface SimCar {
  /** Unique within the race. */
  key: string;
  personId: string | null;
  driverName: string;
  teamId: string | null;
  teamName: string | null;
  carNumber: string | null;
  manufacturerId: string | null;
  manufacturerName: string | null;
  /** Ratings in force for the season (missing = unknown). */
  driver: Record<string, ResolvedRating>;
  team: Record<string, ResolvedRating>;
  make: Record<string, ResolvedRating>;
}

export interface SimRaceConfig {
  key: string;
  index: number;
  name: string;
  year: number;
  /** Championship round (null = non-points). */
  round: number | null;
  trackName: string;
  layoutName: string | null;
  surface: Surface;
  lengthMiles: number | null;
  track: Record<string, ResolvedRating>;
  scheduledLaps: number;
  /** Starting-field limit (null = every entry starts). */
  maxStarters: number | null;
  conditions: RaceConditions;
  /** Archive race this configuration was read from, if any. */
  archiveRaceId: string | null;
  /**
   * Reference pole speed for time trials (the fastest simulated car runs it),
   * and where it came from. null = none known: no speeds.
   * (Absent in snapshots made before model sim-1.1.0.)
   */
  referenceSpeed?: { mph: number; source: string } | null;
  /**
   * An estimated lap, only to print lead-lap gaps in seconds when the track's
   * length or a real speed is not on file. (Absent in older snapshots.)
   */
  estimatedLap?: { seconds: number; basis: string } | null;
}

/** State carried from race to race by the season simulator (explicit mechanisms only). */
export interface CarryState {
  /** Confidence shift in rating points (−10…+10), by driver. */
  confidence: Record<string, number>;
  /** Drivers under title pressure for this race. */
  pressure: Record<string, number>;
  /** Driver keys in points order, for fields set by points. */
  pointsOrder: string[];
}

export interface RaceSimInput {
  seed: string;
  modelVersion: string;
  race: SimRaceConfig;
  era: ResolvedEra;
  cars: SimCar[];
  relationships: EffectiveRelationship[];
  carry?: CarryState;
  /** Safety measures in force: multiplies the chance a crash is fatal (1 = none; see safety.ts). */
  safetyFactor?: number;
}

export type EventClass = "MECHANICAL_FAILURE" | "DRIVER_ERROR" | "RACING_INCIDENT" | "CONTACT" | "CAUTION" | "RESTART" | "WEATHER" | "PIT" | "SAFETY";

export interface SimEvent {
  seq: number;
  lap: number;
  /** e.g. SPIN, ACCIDENT, ENGINE_FAILURE, CAUTION, RAIN_STOP… */
  type: string;
  classification: EventClass;
  carKeys: string[];
  personIds: string[];
  description: string;
  /** Position, laps run, relationship in force, track — whatever influenced it. */
  context: Record<string, unknown>;
  /** What it did to the race. */
  effects: Record<string, unknown>;
  /** Every event is a simulation output, never a historical fact. Intent is never inferred. */
  confidence: "SIMULATED";
}

export interface CarResult {
  key: string;
  personId: string | null;
  driverName: string;
  teamId: string | null;
  teamName: string | null;
  carNumber: string | null;
  manufacturerId: string | null;
  manufacturerName: string | null;
  qualifyingPosition: number | null;
  /** Simulated time-trial speed (null when the field was not set by time trial, or no reference speed is known). */
  qualifyingSpeedMph: number | null;
  startPosition: number | null;
  finishPosition: number | null;
  outcome: "FINISHED" | "DNF" | "DID_NOT_QUALIFY";
  status: string;
  statusCategory: "RUNNING" | "MECHANICAL" | "ACCIDENT" | "OTHER" | null;
  lapsCompleted: number | null;
  /** Laps behind the winner at the finish (0 = lead lap; null = did not start). */
  behindLaps: number | null;
  /**
   * Seconds behind the winner, for lead-lap cars only, when the race has a lap
   * time (track length at the reference pole speed, else an estimated lap). Simulated, never historical.
   */
  behindSeconds: number | null;
  lapsLed: number;
  retiredLap: number | null;
  /** The driver was fatally injured in a crash in this race (simulated; absent = no). */
  fatal?: boolean;
  /** Points from the archive's own engine (filled in by points.ts). */
  driverPoints: number | null;
  ownerPoints: number | null;
}

export interface RaceSimResult {
  key: string;
  index: number;
  name: string;
  modelVersion: string;
  seed: string;
  scheduledLaps: number;
  actualLaps: number;
  shortened: boolean;
  shortenedReason: string | null;
  results: CarResult[];
  lapLeaders: { key: string; fromLap: number; toLap: number }[];
  leadChanges: number;
  leaders: number;
  cautions: number;
  cautionLaps: number;
  poleKey: string | null;
  poleMethod: "QUALIFYING" | "DRAW" | "POINTS" | "OTHER";
  winnerKey: string | null;
  events: SimEvent[];
  /**
   * Entries that did not take part because the driver had died earlier in the
   * simulated season (season runs from model sim-1.3.0; absent = none).
   */
  absent?: { key: string; personId: string | null; driverName: string; reason: string }[];
  /** Inputs the engine needed but did not have, and what it used instead. */
  assumptions: string[];
  /** The car-level factors the engine derived (for the report). */
  factors: { key: string; pace: number; reliability: number; unknownRatings: string[] }[];
}
