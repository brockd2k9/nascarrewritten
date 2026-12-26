import type { PointsRules } from "./rules";

/**
 * Engine input. Plain data only (numbers, strings, booleans, null) so the
 * engine is deterministic, serialisable and testable without a database.
 * `null` always means "unknown" — never zero.
 */

export type Outcome = "FINISHED" | "DNF" | "STARTED" | "DID_NOT_QUALIFY" | "WITHDRAWN" | "DID_NOT_START" | "DISQUALIFIED" | "UNKNOWN";
export type DataStatus = "VERIFIED" | "PROVISIONAL" | "INCOMPLETE" | "UNKNOWN";
export type DataCategory = "RESULTS" | "QUALIFYING" | "LAPS_LED" | "CAUTIONS" | "RED_FLAGS" | "WEATHER" | "FASTEST_LAP" | "PRIZE_MONEY";
export const DATA_CATEGORIES: DataCategory[] = ["RESULTS", "QUALIFYING", "LAPS_LED", "CAUTIONS", "RED_FLAGS", "WEATHER", "FASTEST_LAP", "PRIZE_MONEY"];
export type WeatherOutcome = "AS_SCHEDULED" | "DELAYED" | "SHORTENED" | "DELAYED_AND_SHORTENED" | "POSTPONED" | "CANCELLED" | "OTHER";

export interface AdjustmentInput {
  id: string;
  championship: "DRIVER" | "OWNER";
  personId: string | null;
  teamId: string | null;
  carNumber: string | null;
  raceId: string | null;
  delta: number;
  reason: string;
}

export interface SeasonInput {
  id: string;
  year: number;
  seriesId: string;
  /** Season status COMPLETE: only complete seasons award championships. */
  complete: boolean;
  driverRules: PointsRules | null;
  /** Falls back to driverRules when null. */
  ownerRules: PointsRules | null;
  adjustments: AdjustmentInput[];
}

export interface RaceInput {
  id: string;
  seasonId: string;
  round: number | null;
  sequence: number;
  trackId: string;
  layoutId: string | null;
  status: "SCHEDULED" | "COMPLETED" | "POSTPONED" | "CANCELLED";
  /** Only races with published results contribute driver statistics. */
  published: boolean;
  countsForPoints: boolean;
  countsForWins: boolean;
  countsForStats: boolean;
  pointsRulesOverride: PointsRules | null;
  scheduledLaps: number | null;
  actualLaps: number | null;
  scheduledDistanceMiles: number | null;
  actualDistanceMiles: number | null;
  cautions: number | null;
  cautionLaps: number | null;
  leadChanges: number | null;
  leaders: number | null;
  marginLaps: number | null;
  marginSeconds: number | null;
  averageSpeedMph: number | null;
  weatherOutcome: WeatherOutcome | null;
  weatherDelayCount: number | null;
  weatherDelayMinutes: number | null;
  delays: { durationMinutes: number | null }[];
  cautionDetails: { laps: number | null }[];
  redFlagDetails: { durationMinutes: number | null }[];
  leadSegments: { entryId: string; fromLap: number; toLap: number }[];
  poleEntryId: string | null;
  poleNotAwarded: boolean;
  /** How the recorded pole was decided; only QUALIFYING earns a pole bonus. */
  poleMethod: "QUALIFYING" | "POINTS" | "DRAW" | "OTHER";
  /** Documented most-laps leader when lap counts are unknown. */
  mostLapsLedEntryId: string | null;
  /** Every lap leader is recorded; unrecorded cars did not lead. */
  lapLeadersComplete: boolean;
  fastestLap: { entryId: string | null; timeSec: number | null; speedMph: number | null; lap: number | null } | null;
  dataStatus: Partial<Record<DataCategory, DataStatus>>;
}

export interface EntryInput {
  id: string;
  raceId: string;
  driverId: string | null;
  teamId: string | null;
  carNumber: string | null;
  manufacturerId: string | null;
  outcome: Outcome;
  qualifyingPosition: number | null;
  qualifyingSpeedMph: number | null;
  startPosition: number | null;
  finishPosition: number | null;
  lapsCompleted: number | null;
  lapsLed: number | null;
  /** Documented led ≥ 1 lap (true) / none (false) when the count is unknown; null = not documented. */
  ledLap?: boolean | null;
  prizeMoney: number | null;
  pointsEligible: boolean;
}

export interface EngineInput {
  seriesId: string;
  /** Prefix for stat-line and event keys (empty for the premier series). */
  keyPrefix?: string;
  seasons: SeasonInput[];
  races: RaceInput[];
  entries: EntryInput[];
}

/** Engine output for one entry. */
export interface EntryStatOut {
  entryId: string;
  raceId: string;
  seasonId: string;
  driverId: string | null;
  teamId: string | null;
  carNumber: string | null;
  manufacturerId: string | null;
  trackId: string;
  layoutId: string | null;
  isStart: boolean;
  isWin: boolean;
  isPole: boolean;
  isTop5: boolean;
  isTop10: boolean;
  isDnf: boolean;
  isDq: boolean;
  countsForStats: boolean;
  driverPoints: number | null;
  ownerPoints: number | null;
  /** Confirmed points plus undocumented bonuses that are possible (S10). */
  driverMaxPoints: number | null;
  ownerMaxPoints: number | null;
  pointsDetail: { driver: unknown; owner: unknown } | null;
}

export interface StandingsRowOut {
  seasonId: string;
  championship: "DRIVER" | "OWNER";
  round: number;
  raceId: string;
  position: number;
  subjectKey: string;
  driverId: string | null;
  teamId: string | null;
  carNumber: string | null;
  points: number;
  /** Highest total the undocumented bonuses could give (≥ points). */
  maxPoints: number;
  unknownPointsRaces: number;
  starts: number;
  wins: number;
  poles: number;
  top5: number;
  top10: number;
  dnf: number;
  lapsLed: number;
  behind: number;
  change: number | null;
  tied: boolean;
  isFinal: boolean;
  tiebreak: string | null;
}

export type Scope = "CAREER" | "SEASON" | "TRACK";
export type Subject = "DRIVER" | "TEAM" | "MANUFACTURER" | "OWNER_CAR";

export interface StatLineOut {
  key: string;
  scope: Scope;
  subjectType: Subject;
  subjectId: string;
  seriesId: string;
  seasonId: string | null;
  trackId: string | null;
  entries: number;
  starts: number;
  wins: number;
  poles: number;
  top5: number;
  top10: number;
  dnf: number;
  dq: number;
  dnq: number;
  finishesKnown: number;
  avgFinish: number | null;
  startsKnown: number;
  avgStart: number | null;
  bestFinish: number | null;
  lapsCompleted: number;
  lapsCompletedKnown: number;
  lapsLed: number;
  lapsLedKnown: number;
  racesLed: number;
  prizeMoney: number | null;
  prizeMoneyKnown: number;
  winPct: number | null;
  top5Pct: number | null;
  top10Pct: number | null;
  dnfPct: number | null;
  points: number | null;
  finalPosition: number | null;
  behindLeader: number | null;
  championships: number | null;
  winsFromPole: number;
  winsOutsideTop10: number;
  fastestLaps: number;
  shortenedWins: number;
  delayedWins: number;
  longestWinStreak: number | null;
  longestTop5Streak: number | null;
  longestTop10Streak: number | null;
  longestStartStreak: number | null;
  winningSeasonStreak: number | null;
  bestQualifyingSpeed: number | null;
  fastestRaceLapSpeed: number | null;
  extra: StatLineExtra;
}

export interface StatLineExtra {
  /** Starts whose finish position is unknown, starts with unknown outcome, etc. */
  unknown: { finish: number; start: number; dnfStatus: number; outcome: number; points: number };
  longestPoleStreak: number | null;
  /** Chronologically first/last start (race ids). */
  firstStartRaceId: string | null;
  lastStartRaceId: string | null;
  firstWinRaceId: string | null;
  lastWinRaceId: string | null;
  seasons: number;
}

export interface RaceStatOut {
  raceId: string;
  seasonId: string;
  trackId: string;
  layoutId: string | null;
  winnerEntryId: string | null;
  poleEntryId: string | null;
  starters: number;
  cautions: number | null;
  cautionLaps: number | null;
  redFlags: number | null;
  redFlagMinutes: number | null;
  leaders: number | null;
  leadChanges: number | null;
  weatherDelays: number | null;
  weatherMinutes: number | null;
  isDelayed: boolean | null;
  isShortened: boolean | null;
  isPostponed: boolean | null;
  isCancelled: boolean | null;
  completeness: Record<DataCategory, { status: DataStatus; set: boolean; gaps: string[] }>;
  issues: Issue[];
}

export interface Issue {
  level: "error" | "warning";
  code: string;
  message: string;
  entryId?: string;
}

export interface EventAggregateOut {
  key: string;
  /** Set by computeAll: the series the aggregate belongs to. */
  seriesId?: string;
  scope: "ALL" | "SEASON" | "TRACK" | "LAYOUT";
  scopeId: string | null;
  races: number;
  delayed: number;
  shortened: number;
  postponed: number;
  cancelled: number;
  weatherKnown: number;
  cautions: number;
  cautionsKnown: number;
  cautionLaps: number;
  cautionLapsKnown: number;
  redFlags: number;
  redFlagsKnown: number;
  redFlagMinutes: number;
  redFlagMinutesKnown: number;
  leadChanges: number;
  leadChangesKnown: number;
  extra: {
    avgLapsPerCaution: number | null;
    avgRedFlagMinutes: number | null;
    longestRedFlagMinutes: number | null;
    mostCautionsInRace: number | null;
    mostRedFlagsInRace: number | null;
  };
}

export interface RecordEntryOut {
  /** Set by computeAll: the series that produced the record. */
  seriesId?: string;
  recordKey: string;
  period: string;
  trackId: string | null;
  layoutId: string | null;
  rank: number;
  value: number;
  display: string;
  subjectType: string;
  subjectId: string;
  seasonId: string | null;
  raceId: string | null;
  detail: Record<string, unknown> | null;
}

export interface EngineOutput {
  entryStats: EntryStatOut[];
  raceStats: RaceStatOut[];
  standings: StandingsRowOut[];
  statLines: StatLineOut[];
  eventAggregates: EventAggregateOut[];
  records: RecordEntryOut[];
}
