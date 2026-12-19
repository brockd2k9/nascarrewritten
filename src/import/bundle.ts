import { z } from "zod";

/**
 * The import bundle: the ONE intermediate format every import source is
 * converted into (a CSV of results, a JSON season file, a future data source).
 * The rest of the pipeline — matching, planning, dry run, commit — only ever
 * sees a bundle. It is also the documented JSON format for a full season.
 *
 * Values are lenient: numbers may be given as strings, blanks and nulls mean
 * unknown. References to people, teams, tracks and makes are written as they
 * appear in the source ("Petty, Richard"); "id:<id>" or "slug:<slug>" pins an
 * existing record exactly.
 */

const blank = (v: unknown) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

export const s = (max = 4000) =>
  z.preprocess((v) => (blank(v) ? null : typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : v), z.string().max(max).nullable().default(null));

export const int = (min = 0, max = 1_000_000) =>
  z.preprocess(
    (v) => (blank(v) ? null : typeof v === "string" ? Number(v.replace(/,/g, "").trim()) : v),
    z.number({ error: "Must be a whole number" }).int("Must be a whole number").min(min, `Must be at least ${min}`).max(max, `Must be at most ${max}`).nullable().default(null),
  );

export const dec = (min = 0, max = 1_000_000_000) =>
  z.preprocess(
    (v) => (blank(v) ? null : typeof v === "string" ? Number(v.replace(/[$,]/g, "").trim()) : v),
    z.number({ error: "Must be a number" }).min(min, `Must be at least ${min}`).max(max).nullable().default(null),
  );

export const bool = () =>
  z.preprocess((v) => {
    if (blank(v)) return null;
    if (typeof v === "boolean") return v;
    const t = String(v).trim().toLowerCase();
    if (["y", "yes", "true", "1", "x"].includes(t)) return true;
    if (["n", "no", "false", "0"].includes(t)) return false;
    return v;
  }, z.boolean({ error: "Use yes or no" }).nullable().default(null));

/** Enum given loosely: "Did not qualify", "did_not_qualify" and "DNQ" all work via `aliases`. */
export const en = <const T extends readonly [string, ...string[]]>(values: T, aliases: Record<string, T[number]> = {}) =>
  z.preprocess((v) => {
    if (blank(v)) return null;
    const t = String(v).trim();
    const key = t.toUpperCase().replace(/[\s-]+/g, "_");
    if ((values as readonly string[]).includes(key)) return key;
    const a = aliases[t.toLowerCase()] ?? aliases[key.toLowerCase()];
    return a ?? t;
  }, z.enum(values, { error: `Use one of: ${values.join(", ")}` }).nullable().default(null));

export const CANON = ["HISTORICAL", "ALTERED", "INVENTED", "UNREVIEWED"] as const;
const canon = () => en(CANON, { historical: "HISTORICAL", real: "HISTORICAL", altered: "ALTERED", changed: "ALTERED", invented: "INVENTED", fictional: "INVENTED" });

export const OUTCOMES = ["FINISHED", "DNF", "DID_NOT_QUALIFY", "WITHDRAWN", "DID_NOT_START", "DISQUALIFIED", "STARTED", "UNKNOWN"] as const;
export const OUTCOME_ALIASES: Record<string, (typeof OUTCOMES)[number]> = {
  running: "FINISHED",
  run: "FINISHED",
  finished: "FINISHED",
  "flagged": "FINISHED",
  dnf: "DNF",
  out: "DNF",
  "did not finish": "DNF",
  dnq: "DID_NOT_QUALIFY",
  "did not qualify": "DID_NOT_QUALIFY",
  "failed to qualify": "DID_NOT_QUALIFY",
  wd: "WITHDRAWN",
  withdrew: "WITHDRAWN",
  withdrawn: "WITHDRAWN",
  dns: "DID_NOT_START",
  "did not start": "DID_NOT_START",
  dq: "DISQUALIFIED",
  dsq: "DISQUALIFIED",
  disqualified: "DISQUALIFIED",
  started: "STARTED",
  unknown: "UNKNOWN",
  "?": "UNKNOWN",
};
export const WEATHER = ["AS_SCHEDULED", "DELAYED", "SHORTENED", "DELAYED_AND_SHORTENED", "POSTPONED", "CANCELLED", "OTHER"] as const;
export const DATA_STATUS = ["VERIFIED", "PROVISIONAL", "INCOMPLETE", "UNKNOWN"] as const;
export const DATA_CATEGORIES = ["RESULTS", "QUALIFYING", "LAPS_LED", "CAUTIONS", "RED_FLAGS", "WEATHER", "FASTEST_LAP", "PRIZE_MONEY"] as const;

/** A partial date as text: YYYY, YYYY-MM or YYYY-MM-DD. */
const pdate = () => s(10);

export const personSchema = z.object({
  /** As written: "Richard Petty", "Petty, Richard", "slug:richard-petty". */
  name: s(160),
  firstName: s(60),
  middleName: s(60),
  lastName: s(60),
  suffix: s(10),
  nickname: s(60),
  birth: pdate(),
  birthPlace: s(120),
  death: pdate(),
  deathPlace: s(120),
  hometown: s(120),
  nationality: s(60),
  roles: z.preprocess((v) => (typeof v === "string" ? v.split(/[;,|]/).map((x) => x.trim().toUpperCase().replace(/\s+/g, "_")).filter(Boolean) : v ?? []), z.array(z.enum(["DRIVER", "OWNER", "CREW_CHIEF", "OFFICIAL", "OTHER"])).default([])),
  aliases: z.preprocess((v) => (typeof v === "string" ? v.split(/[;|]/).map((x) => x.trim()).filter(Boolean) : v ?? []), z.array(z.string().max(120)).default([])),
  isPublic: bool(),
  canonStatus: canon(),
  notes: s(),
  biography: s(100_000),
});

export const teamSchema = z.object({
  name: s(160),
  foundedYear: int(1900, 2100),
  closedYear: int(1900, 2100),
  baseLocation: s(120),
  owner: s(160),
  canonStatus: canon(),
  notes: s(),
  history: s(100_000),
});

export const layoutSchema = z.object({
  name: s(120),
  lengthMiles: dec(0.01, 50),
  surface: en(["DIRT", "PAVED", "MIXED", "SAND", "UNKNOWN"], { asphalt: "PAVED", paved: "PAVED", concrete: "PAVED", beach: "SAND" }),
  shape: en(["OVAL", "TRI_OVAL", "QUAD_OVAL", "D_OVAL", "TRIANGLE", "ROAD_COURSE", "BEACH_ROAD_COURSE", "STREET_COURSE", "OTHER", "UNKNOWN"], { "tri-oval": "TRI_OVAL", "road course": "ROAD_COURSE" }),
  banking: s(120),
  validFrom: int(1900, 2100),
  validTo: int(1900, 2100),
});

export const trackSchema = z.object({
  name: s(160),
  city: s(120),
  state: s(60),
  country: s(60),
  openedYear: int(1900, 2100),
  closedYear: int(1900, 2100),
  canonStatus: canon(),
  notes: s(),
  layouts: z.array(layoutSchema).default([]),
  history: s(100_000),
});

export const manufacturerSchema = z.object({
  name: s(120),
  country: s(60),
  notes: s(),
  models: z.array(z.object({ name: s(120), firstYear: int(1900, 2100), lastYear: int(1900, 2100) })).default([]),
});

export const pointsSystemSchema = z.object({
  name: s(120),
  description: s(),
  /** Points by finishing position: "175, 170, 165" or [175, 170, 165]. */
  positions: z.preprocess((v) => (Array.isArray(v) ? v.join(", ") : v), s()),
  beyondTable: dec(0, 10000),
  distanceBasis: en(["SCHEDULED", "ACTUAL"]),
  distanceBands: s(),
  perLap: dec(0, 1000),
  startBonus: dec(0, 10000),
  winBonus: dec(0, 10000),
  ledLapBonus: dec(0, 10000),
  mostLapsLedBonus: dec(0, 10000),
  poleBonus: dec(0, 10000),
  qualifyingPositions: z.preprocess((v) => (Array.isArray(v) ? v.join(", ") : v), s()),
  disqualifiedEarnPoints: bool(),
  rounding: en(["NONE", "ROUND", "FLOOR"]),
  zeroFloor: en(["NONE", "RUNNING", "FINAL"]),
  tiebreakers: z.preprocess((v) => (typeof v === "string" ? v.split(/[;,|]/).map((x) => x.trim().toUpperCase().replace(/\s+/g, "_")).filter(Boolean) : v ?? []), z.array(z.string()).default([])),
});

export const seasonSchema = z.object({
  year: int(1900, 2100),
  status: en(["PLANNED", "IN_PROGRESS", "COMPLETE"], { complete: "COMPLETE", completed: "COMPLETE", "in progress": "IN_PROGRESS" }),
  driverPointsSystem: s(120),
  ownerPointsSystem: s(120),
  scheduledRaceCount: int(0, 200),
  canonStatus: canon(),
  notes: s(),
  summaryTitle: s(200),
  summary: s(100_000),
});

export const reliefSchema = z.object({ driver: s(160), fromLap: int(0, 5000), toLap: int(0, 5000), lapsDriven: int(0, 5000), notes: s(500) });

export const entrySchema = z.object({
  finish: int(1, 999),
  start: int(1, 999),
  driver: s(160),
  substituteFor: s(160),
  carNumber: s(10),
  team: s(160),
  make: s(120),
  model: s(120),
  sponsor: s(200),
  crewChief: s(160),
  qualifyingPosition: int(1, 999),
  qualifyingSpeedMph: dec(0, 400),
  qualifyingTimeSec: dec(0, 100000),
  qualifyingNote: s(200),
  laps: int(0, 5000),
  lapsLed: int(0, 5000),
  /** Documented as leading at least one lap (when the count is unknown). Blank = not documented. */
  ledLap: bool(),
  status: en(OUTCOMES, OUTCOME_ALIASES),
  reason: s(200),
  prizeMoney: dec(0, 100_000_000),
  /** Points as printed in the source. Only checked against the calculated points; never stored. */
  points: dec(-10000, 100000),
  pointsEligible: bool(),
  canonStatus: canon(),
  notes: s(),
  relief: z.array(reliefSchema).default([]),
});

export const cautionSchema = z.object({ number: int(1, 500), startLap: int(0, 5000), greenLap: int(0, 5000), laps: int(0, 5000), reason: s(300), involved: z.preprocess((v) => (typeof v === "string" ? v.split(/[;|]/).map((x) => x.trim()).filter(Boolean) : v ?? []), z.array(z.string()).default([])), notes: s(500) });
export const redFlagSchema = z.object({ number: int(1, 100), lap: int(0, 5000), durationMinutes: int(0, 10000), reason: s(300), notes: s(500) });
export const delaySchema = z.object({ sequence: int(1, 100), lap: int(0, 5000), durationMinutes: int(0, 10000), reason: s(300), notes: s(500) });
/** A row with no laps and no segment records only that the driver led at least one lap. */
export const leaderSchema = z.object({ driver: s(160), carNumber: s(10), lapsLed: int(0, 5000), fromLap: int(1, 5000), toLap: int(1, 5000), mostLaps: bool() });

export const raceSchema = z.object({
  season: int(1900, 2100),
  /** How other files and rows refer to this race: a round number, a name, a slug or a date. */
  ref: s(160),
  sequence: int(1, 500),
  round: int(1, 500),
  name: s(200),
  date: pdate(),
  track: s(160),
  layout: s(120),
  type: en(["POINTS", "NON_POINTS", "EXHIBITION", "QUALIFYING_RACE"], { points: "POINTS", "non-points": "NON_POINTS", exhibition: "EXHIBITION" }),
  status: en(["SCHEDULED", "COMPLETED", "POSTPONED", "CANCELLED"], { complete: "COMPLETED", completed: "COMPLETED", run: "COMPLETED" }),
  countsForPoints: bool(),
  countsForWins: bool(),
  countsForStats: bool(),
  scheduledLaps: int(0, 5000),
  scheduledDistanceMiles: dec(0, 5000),
  actualLaps: int(0, 5000),
  actualDistanceMiles: dec(0, 5000),
  averageSpeedMph: dec(0, 400),
  durationSeconds: int(0, 1_000_000),
  attendance: int(0, 10_000_000),
  purse: dec(0, 100_000_000),
  marginOfVictory: s(120),
  marginLaps: int(0, 5000),
  marginSeconds: dec(0, 100000),
  cautions: int(0, 500),
  cautionLaps: int(0, 5000),
  leaders: int(0, 200),
  leadChanges: int(0, 1000),
  shortenedReason: s(300),
  weatherOutcome: en(WEATHER, { "as scheduled": "AS_SCHEDULED", delayed: "DELAYED", shortened: "SHORTENED", "rain shortened": "SHORTENED", postponed: "POSTPONED", cancelled: "CANCELLED", canceled: "CANCELLED" }),
  weather: s(300),
  rain: bool(),
  trackConditions: s(300),
  temperatureF: int(-40, 140),
  originalDate: s(10),
  weatherDelayCount: int(0, 100),
  weatherDelayMinutes: int(0, 10000),
  weatherNotes: s(),
  /** Official pole winner as recorded (never inferred from qualifying); "none" = no pole awarded. */
  pole: s(160),
  poleMethod: en(["QUALIFYING", "POINTS", "DRAW", "OTHER"], { qualifying: "QUALIFYING", qualified: "QUALIFYING", points: "POINTS", "by points": "POINTS", draw: "DRAW" }),
  /** Every lap leader of this race is listed: cars not listed did not lead. */
  lapLeadersComplete: bool(),
  fastestLapDriver: s(160),
  fastestLapTimeSec: dec(0, 100000),
  fastestLapSpeedMph: dec(0, 400),
  fastestLapNumber: int(1, 5000),
  canonStatus: canon(),
  notes: s(),
  recapTitle: s(200),
  recap: s(100_000),
  entries: z.array(entrySchema).default([]),
  qualifying: z.array(entrySchema).default([]),
  cautionList: z.array(cautionSchema).default([]),
  redFlags: z.array(redFlagSchema).default([]),
  weatherDelays: z.array(delaySchema).default([]),
  lapLeaders: z.array(leaderSchema).default([]),
  dataStatus: z.partialRecord(z.enum(DATA_CATEGORIES), en(DATA_STATUS)).default({}),
});

export const adjustmentSchema = z.object({
  season: int(1900, 2100),
  championship: en(["DRIVER", "OWNER"], { drivers: "DRIVER", owners: "OWNER" }),
  driver: s(160),
  team: s(160),
  carNumber: s(10),
  race: s(160),
  delta: int(-100000, 100000),
  reason: s(1000),
});

/** Championship information from a source (final or after-round standings). Checked against the calculated standings; never stored. */
export const standingSchema = z.object({
  season: int(1900, 2100),
  championship: en(["DRIVER", "OWNER"], { drivers: "DRIVER", owners: "OWNER" }),
  afterRace: s(160),
  position: int(1, 999),
  driver: s(160),
  team: s(160),
  carNumber: s(10),
  points: dec(-100000, 1_000_000),
  wins: int(0, 500),
});

export const contentSchema = z.object({
  kind: en(["RACE_RECAP", "SEASON_SUMMARY", "BIOGRAPHY", "TEAM_HISTORY", "TRACK_HISTORY", "MANUFACTURER_HISTORY"], {
    recap: "RACE_RECAP",
    "race recap": "RACE_RECAP",
    summary: "SEASON_SUMMARY",
    "season summary": "SEASON_SUMMARY",
    bio: "BIOGRAPHY",
    biography: "BIOGRAPHY",
  }),
  /** Season year for summaries; "1975 / Daytona 500" style race ref (season + race columns) for recaps; a name for others. */
  season: int(1900, 2100),
  race: s(160),
  subject: s(160),
  title: s(200),
  body: s(100_000),
});

export const divergenceSchema = z.object({
  title: s(200),
  year: int(1900, 2100),
  entityType: en(["Race", "Person", "Team", "Track", "Season"]),
  entity: s(200),
  realWorldOutcome: s(4000),
  alternateOutcome: s(4000),
  rationale: s(4000),
  consequences: s(4000),
  status: canon(),
});

export const bundleSchema = z.object({
  format: z.literal("nascar-rewritten-import").optional(),
  version: z.number().optional(),
  pointsSystems: z.array(pointsSystemSchema).default([]),
  seasons: z.array(seasonSchema).default([]),
  people: z.array(personSchema).default([]),
  teams: z.array(teamSchema).default([]),
  tracks: z.array(trackSchema).default([]),
  manufacturers: z.array(manufacturerSchema).default([]),
  races: z.array(raceSchema).default([]),
  adjustments: z.array(adjustmentSchema).default([]),
  standings: z.array(standingSchema).default([]),
  content: z.array(contentSchema).default([]),
  divergenceNotes: z.array(divergenceSchema).default([]),
});

export type Bundle = z.infer<typeof bundleSchema>;
export type BPerson = z.infer<typeof personSchema>;
export type BTeam = z.infer<typeof teamSchema>;
export type BTrack = z.infer<typeof trackSchema>;
export type BManufacturer = z.infer<typeof manufacturerSchema>;
export type BPoints = z.infer<typeof pointsSystemSchema>;
export type BSeason = z.infer<typeof seasonSchema>;
export type BRace = z.infer<typeof raceSchema>;
export type BEntry = z.infer<typeof entrySchema>;
export type BCaution = z.infer<typeof cautionSchema>;
export type BRedFlag = z.infer<typeof redFlagSchema>;
export type BDelay = z.infer<typeof delaySchema>;
export type BLeader = z.infer<typeof leaderSchema>;
export type BAdjustment = z.infer<typeof adjustmentSchema>;
export type BStanding = z.infer<typeof standingSchema>;
export type BContent = z.infer<typeof contentSchema>;
export type BDivergence = z.infer<typeof divergenceSchema>;

export const emptyBundle = (): Bundle => bundleSchema.parse({});

/** Where a value came from, for error reports: file and row (1-based, header = row 1). */
export interface Origin {
  file: string;
  row: number | null;
  path?: string;
}

export interface ImportIssue {
  level: "error" | "warning" | "info";
  code: string;
  message: string;
  origin?: Origin;
  /** Race key or entity ref the issue is about, for grouping. */
  subject?: string;
}
