/**
 * The slice of the existing archive an import is matched and compared
 * against. Plain data so the matcher and planner stay pure and testable.
 */

export interface WPerson {
  id: string;
  slug: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  suffix: string | null;
  nickname: string | null;
  birthYear: number | null;
  aliases: string[];
}
export interface WNamed {
  id: string;
  slug: string;
  name: string;
  names: { name: string; startYear: number | null; endYear: number | null }[];
  city?: string | null;
  /** Teams: founded/closed. Tracks: opened/closed. */
  fromYear?: number | null;
  toYear?: number | null;
}
export interface WLayout {
  id: string;
  trackId: string;
  name: string;
  lengthMiles: number | null;
  validFrom: number | null;
  validTo: number | null;
}
export interface WTrack extends WNamed {
  layouts: WLayout[];
}
export interface WMake {
  id: string;
  slug: string;
  name: string;
  models: { id: string; name: string; firstYear: number | null; lastYear: number | null }[];
}
export interface WSeason {
  id: string;
  year: number;
  status: string;
  isLocked: boolean;
  scheduledRaceCount: number | null;
  driverPointsSystemId: string | null;
  ownerPointsSystemId: string | null;
  notes: string | null;
}
export interface WPoints {
  id: string;
  name: string;
  slug: string;
}
export interface WEntry {
  id: string;
  driverId: string | null;
  recordedDriverName: string | null;
  carNumber: string | null;
  teamId: string | null;
  manufacturerId: string | null;
  carModelId: string | null;
  finishPosition: number | null;
  startPosition: number | null;
  qualifyingPosition: number | null;
  qualifyingSpeedMph: number | null;
  lapsCompleted: number | null;
  lapsLed: number | null;
  entryOutcome: string;
  finishStatusText: string | null;
  prizeMoney: number | null;
}
export interface WRace {
  id: string;
  seasonId: string;
  year: number;
  round: number | null;
  sequence: number;
  name: string;
  slug: string;
  date: string | null;
  trackId: string;
  layoutId: string | null;
  status: string;
  resultsState: string;
  fields: Record<string, string | number | boolean | null>;
  entries: WEntry[];
  cautionCount: number;
  redFlagCount: number;
  delayCount: number;
}
export interface World {
  currentYear: number;
  /** Universe clock, YYYY-MM-DD. */
  currentDate: string;
  premierSeriesId: string | null;
  people: WPerson[];
  teams: WNamed[];
  tracks: WTrack[];
  makes: WMake[];
  seasons: WSeason[];
  pointsSystems: WPoints[];
  races: WRace[];
}

/** Race fields compared when an imported race already exists. */
export const RACE_COMPARE_FIELDS = [
  "name",
  "date",
  "round",
  "sequence",
  "trackId",
  "layoutId",
  "type",
  "status",
  "scheduledLaps",
  "scheduledDistanceMiles",
  "actualLaps",
  "actualDistanceMiles",
  "averageSpeedMph",
  "durationSeconds",
  "attendance",
  "totalPurse",
  "marginOfVictory",
  "cautions",
  "cautionLaps",
  "leaders",
  "leadChanges",
  "shortenedReason",
  "weatherOutcome",
  "weather",
  "rain",
  "temperatureF",
  "trackConditions",
  "weatherDelayCount",
  "weatherDelayMinutes",
  "fastestLapSpeedMph",
  "fastestLapTimeSec",
  "fastestLapNumber",
  "canonStatus",
] as const;
