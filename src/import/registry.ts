import type { z } from "zod";
import {
  adjustmentSchema,
  bundleSchema,
  cautionSchema,
  contentSchema,
  delaySchema,
  divergenceSchema,
  emptyBundle,
  entrySchema,
  layoutSchema,
  leaderSchema,
  manufacturerSchema,
  personSchema,
  pointsSystemSchema,
  raceSchema,
  redFlagSchema,
  seasonSchema,
  standingSchema,
  teamSchema,
  trackSchema,
  type BRace,
  type Bundle,
  type ImportIssue,
  type Origin,
} from "./bundle";
import { norm } from "./names";

/**
 * Every supported import type, declared once. The wizard, the templates, the
 * column auto-mapping and the CSV/JSON → bundle conversion are all driven by
 * these definitions. Adding a type (or a new source format) means adding a
 * definition here; the pipeline after the bundle does not change.
 */

export interface FieldDef {
  key: string;
  label: string;
  required?: boolean;
  /** Other header spellings recognised by auto-mapping. */
  synonyms?: string[];
  help?: string;
}

export type Row = Record<string, string | number | boolean | null>;

export interface ImportTypeDef {
  id: string;
  label: string;
  group: "Full season" | "Races" | "Race details" | "Entities" | "Championship" | "Writing & continuity";
  description: string;
  /** Row-based types have fields; "season" is a whole bundle. */
  fields: FieldDef[];
  example: Row[];
  toBundle?: (rows: Row[], file: string) => { bundle: Bundle; issues: ImportIssue[] };
}

/** Where each bundle object came from (rows of which file), for error reports. */
export const origins = new WeakMap<object, Origin>();

const f = (key: string, label: string, synonyms: string[] = [], extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, synonyms, ...extra });

const RACE_REF = [
  f("season", "Season (year)", ["year", "yr"], { required: true }),
  f("race", "Race", ["race name", "event", "round", "rd", "race ref", "race number", "race no"], { required: true, help: "Round number, race name, race slug or date (YYYY-MM-DD)." }),
];
const CANON_F = f("canonStatus", "Canon status", ["canon", "history status", "historical status"], { help: "HISTORICAL, ALTERED, INVENTED or blank (unreviewed)." });

/** Parse one row against a schema, collecting issues against the row's origin. */
function parseRow<S extends z.ZodTypeAny>(schema: S, row: Record<string, unknown>, origin: Origin, labels: Map<string, string>, issues: ImportIssue[]): z.infer<S> | null {
  const r = schema.safeParse(row);
  if (r.success) {
    origins.set(r.data as object, origin);
    return r.data;
  }
  for (const i of r.error.issues) {
    const field = String(i.path[0] ?? "");
    issues.push({ level: "error", code: "INVALID_VALUE", message: `${labels.get(field) ?? field}: ${i.message}${row[field] !== undefined && row[field] !== null ? ` (got "${row[field]}")` : ""}`, origin });
  }
  return null;
}

/** Build a race stub that only says which race the row belongs to. */
function stub(b: Bundle, season: number | null, ref: string | null, origin: Origin): BRace {
  const key = `${season}|${norm(ref ?? "")}`;
  let r = b.races.find((x) => `${x.season}|${norm(x.ref ?? "")}` === key && !x.name && !x.track);
  if (!r) {
    r = raceSchema.parse({ season, ref });
    origins.set(r, origin);
    b.races.push(r);
  }
  return r;
}

function rowBuilder(fields: FieldDef[], each: (row: Row, origin: Origin, b: Bundle, issues: ImportIssue[], labels: Map<string, string>) => void) {
  return (rows: Row[], file: string) => {
    const b = emptyBundle();
    const issues: ImportIssue[] = [];
    const labels = new Map(fields.map((x) => [x.key, x.label]));
    rows.forEach((row, i) => {
      const origin: Origin = { file, row: i + 2 };
      for (const req of fields.filter((x) => x.required)) {
        const v = row[req.key];
        if (v === undefined || v === null || String(v).trim() === "") {
          issues.push({ level: "error", code: "REQUIRED", message: `${req.label} is required.`, origin });
          return;
        }
      }
      each(row, origin, b, issues, labels);
    });
    return { bundle: b, issues };
  };
}

const ENTRY_FIELDS = [
  f("finish", "Finish position", ["fin", "pos", "position", "finish pos", "place"]),
  f("start", "Start position", ["st", "start pos", "starting position", "grid"]),
  f("carNumber", "Car number", ["car", "car no", "car #", "#", "number", "no"]),
  f("driver", "Driver", ["driver name", "name"], { required: true, help: "As written in the source. 'slug:richard-petty' or 'id:…' pins an existing driver." }),
  f("substituteFor", "Substitute for", ["sub for", "replacing", "in place of"]),
  f("team", "Team / owner", ["owner", "team name", "entrant"]),
  f("make", "Make", ["manufacturer", "car make"]),
  f("model", "Model", ["car model"]),
  f("sponsor", "Sponsor", []),
  f("crewChief", "Crew chief", ["crew chief", "mechanic"]),
  f("qualifyingPosition", "Qualifying position", ["qual", "qual pos", "qualified"]),
  f("qualifyingSpeedMph", "Qualifying speed (mph)", ["qual speed", "speed"]),
  f("qualifyingTimeSec", "Qualifying time (sec)", ["qual time"]),
  f("laps", "Laps completed", ["laps", "laps run", "laps completed"]),
  f("lapsLed", "Laps led", ["led"]),
  f("ledLap", "Led a lap", ["led a lap", "led lap"], { help: "Yes when a source says the driver led but not for how many laps. Blank = not documented (never read as no)." }),
  f("status", "Status", ["finish status", "outcome", "result"], { help: "Running, DNF, DNQ, Withdrawn, DNS, DQ, Started, Unknown." }),
  f("reason", "Reason out / note", ["reason", "out reason", "why out", "condition"]),
  f("prizeMoney", "Prize money", ["money", "winnings", "purse"]),
  f("points", "Points (as printed)", ["pts", "points"], { help: "Checked against the calculated points; never stored." }),
  f("pointsEligible", "Points eligible", ["eligible"]),
  f("reliefDriver", "Relief driver", ["relief", "relieved by"]),
  f("reliefFromLap", "Relief from lap", ["relief lap"]),
  CANON_F,
  f("notes", "Notes", []),
];

function entryFromRow(row: Row, origin: Origin, labels: Map<string, string>, issues: ImportIssue[]) {
  const { reliefDriver, reliefFromLap, ...rest } = row;
  const e = parseRow(entrySchema, rest, origin, labels, issues);
  if (e && reliefDriver && String(reliefDriver).trim()) e.relief.push({ driver: String(reliefDriver).trim(), fromLap: reliefFromLap ? Number(reliefFromLap) : null, toLap: null, lapsDriven: null, notes: null });
  return e;
}

const POINTS_FIELDS = [
  f("pointsSystem", "Points system name", ["points system", "system"]),
  f("positions", "Points by position", ["points table", "position points"], { help: "Comma-separated: 175, 170, 165, …" }),
  f("beyondTable", "Points beyond the table", ["beyond"]),
  f("distanceBands", "Distance bands", [], { help: "Bands separated by ';', each 'min-max: points, points… / beyond' or 'min+: …', e.g. 0-249.99: 100, 90; 250+: 200, 190." }),
  f("distanceBasis", "Distance basis", [], { help: "SCHEDULED or ACTUAL." }),
  f("perLap", "Points per lap completed", ["per lap"]),
  f("startBonus", "Start bonus", []),
  f("winBonus", "Win bonus", []),
  f("ledLapBonus", "Led-a-lap bonus", ["led lap bonus"]),
  f("mostLapsLedBonus", "Most-laps-led bonus", []),
  f("poleBonus", "Pole bonus", []),
  f("qualifyingPositions", "Qualifying points by position", []),
  f("tiebreakers", "Tiebreakers", [], { help: "MOST_WINS, BEST_FINISH_COUNTBACK, MOST_TOP5, MOST_TOP10, MOST_POLES, MOST_LAPS_LED (in order)." }),
];

export const IMPORT_TYPES: ImportTypeDef[] = [
  {
    id: "season",
    label: "Full season",
    group: "Full season",
    description:
      "Everything for one or more seasons in one JSON file: season and points system, schedule, results, qualifying, race-day statistics, weather, cautions, red flags, lap leaders, fastest laps, recaps and the season summary. For CSV, upload several files of the types below in one import instead.",
    fields: [],
    example: [],
  },
  {
    id: "schedule",
    label: "Race schedule & race facts",
    group: "Races",
    description: "One row per race: when and where, distance, official race-day totals, pole and fastest lap. Creates or updates races.",
    fields: [
      f("season", "Season (year)", ["year"], { required: true }),
      f("round", "Round", ["rd", "race no", "race number"]),
      f("sequence", "Sequence", ["seq", "order"], { help: "Order within the season including non-points events. Defaults to the round." }),
      f("name", "Race name", ["race", "event", "race name"], { required: true }),
      f("date", "Date", ["race date"], { help: "YYYY-MM-DD, YYYY-MM or YYYY." }),
      f("track", "Track", ["track name", "venue", "speedway"], { required: true }),
      f("layout", "Track configuration", ["layout", "configuration", "config"]),
      f("type", "Race type", [], { help: "POINTS, NON_POINTS, EXHIBITION, QUALIFYING_RACE." }),
      f("status", "Status", ["race status"], { help: "COMPLETED, SCHEDULED, POSTPONED, CANCELLED." }),
      f("scheduledLaps", "Scheduled laps", ["laps", "laps scheduled", "sched laps", "scheduled"]),
      f("scheduledDistanceMiles", "Scheduled miles", ["scheduled distance", "distance"]),
      f("actualLaps", "Laps run", ["actual laps", "laps completed"]),
      f("actualDistanceMiles", "Miles run", ["actual distance"]),
      f("averageSpeedMph", "Average speed (mph)", ["avg speed", "average speed"]),
      f("durationSeconds", "Time of race (seconds)", ["duration"]),
      f("attendance", "Attendance", ["crowd"]),
      f("purse", "Purse", ["total purse"]),
      f("marginOfVictory", "Margin of victory", ["margin"]),
      f("cautions", "Cautions (official total)", ["caution flags", "yellows"]),
      f("cautionLaps", "Caution laps", ["laps under caution"]),
      f("leadChanges", "Lead changes", []),
      f("leaders", "Number of leaders", ["leaders"]),
      f("pole", "Official pole winner", ["pole winner", "pole sitter"], { help: "Only an officially recorded pole earns a bonus; it is never taken from qualifying order. Write 'none' if no pole was awarded." }),
      f("poleMethod", "Pole decided by", ["pole method"], { help: "Qualifying (earns the bonus), Points, Draw or Other." }),
      f("lapLeadersComplete", "All lap leaders listed", ["leaders complete"], { help: "Yes only when every driver who led a lap is listed in Lap leaders." }),
      f("fastestLapDriver", "Fastest lap driver", ["fastest lap"]),
      f("fastestLapSpeedMph", "Fastest lap speed", []),
      f("fastestLapTimeSec", "Fastest lap time (sec)", []),
      f("countsForPoints", "Counts for points", []),
      f("countsForStats", "Counts for statistics", [], { help: "No for exhibitions." }),
      CANON_F,
      f("notes", "Notes", []),
    ],
    example: [
      { season: 1952, round: 1, name: "Palm Beach 100", date: "1952-01-20", track: "Palm Beach Speedway", layout: "Half-mile dirt oval", status: "COMPLETED", scheduledLaps: 200, actualLaps: 200, cautions: 3, leadChanges: 4, canonStatus: "INVENTED" },
      { season: 1952, round: 2, name: "Daytona Beach 160", date: "1952-02-10", track: "Daytona Beach Road Course", status: "COMPLETED", scheduledLaps: 37, actualLaps: 37, pole: "none" },
    ],
    toBundle: undefined,
  },
  {
    id: "results",
    label: "Race results (with qualifying)",
    group: "Races",
    description: "One row per car per race, including cars that failed to qualify or withdrew. Races are found by season + race (round, name, slug or date).",
    fields: [...RACE_REF, ...ENTRY_FIELDS],
    example: [
      { season: 1952, race: 1, finish: 1, start: 2, carNumber: "92", driver: "Herb Thomas", team: "Herb Thomas", make: "Hudson", model: "Hornet", qualifyingPosition: 2, laps: 200, lapsLed: 120, status: "Running", prizeMoney: 1000, points: 200, canonStatus: "HISTORICAL" },
      { season: 1952, race: 1, finish: 2, start: 1, carNumber: "42", driver: "Petty, Lee", team: "Petty Enterprises", make: "Plymouth", qualifyingPosition: 1, qualifyingSpeedMph: 61.5, laps: 199, lapsLed: 80, status: "Running" },
      { season: 1952, race: 1, carNumber: "7", driver: "Bob Flock", status: "DNQ" },
    ],
  },
  {
    id: "qualifying",
    label: "Qualifying results",
    group: "Races",
    description: "One row per car: qualifying position, speed and time. Matched to existing or imported entries by driver (or car number); cars not otherwise entered become did-not-qualify entries.",
    fields: [
      ...RACE_REF,
      f("qualifyingPosition", "Qualifying position", ["pos", "position", "qual pos"]),
      f("carNumber", "Car number", ["car", "#", "no"]),
      f("driver", "Driver", ["name"], { required: true }),
      f("team", "Team / owner", ["owner"]),
      f("make", "Make", ["manufacturer"]),
      f("qualifyingSpeedMph", "Speed (mph)", ["speed", "mph"]),
      f("qualifyingTimeSec", "Time (sec)", ["time"]),
      f("qualifyingNote", "Note", ["note"]),
      f("status", "Status", [], { help: "Leave blank for qualifiers; DNQ for cars that failed to qualify." }),
    ],
    example: [
      { season: 1952, race: 1, qualifyingPosition: 1, carNumber: "42", driver: "Lee Petty", qualifyingSpeedMph: 61.5 },
      { season: 1952, race: 1, qualifyingPosition: 2, carNumber: "92", driver: "Herb Thomas", qualifyingSpeedMph: 61.2 },
    ],
  },
  {
    id: "drivers",
    label: "Drivers & people",
    group: "Entities",
    description: "One row per person (drivers, owners, crew chiefs). Matched against existing people by id, slug, name, aliases and birth date; uncertain matches wait for your decision.",
    fields: [
      f("name", "Full name", ["driver", "person", "driver name"], { help: "Either a full name, or first/last name columns." }),
      f("firstName", "First name", ["first", "given name"]),
      f("middleName", "Middle name", ["middle"]),
      f("lastName", "Last name", ["last", "surname", "family name"]),
      f("suffix", "Suffix", ["jr/sr"]),
      f("nickname", "Nickname", ["nick"]),
      f("birth", "Born", ["birth date", "birthdate", "dob", "date of birth"], { help: "YYYY, YYYY-MM or YYYY-MM-DD." }),
      f("birthPlace", "Birthplace", ["born in", "place of birth"]),
      f("death", "Died", ["death date", "date of death"]),
      f("deathPlace", "Place of death", []),
      f("hometown", "Hometown", ["home"]),
      f("nationality", "Nationality", ["country"]),
      f("roles", "Roles", ["role"], { help: "DRIVER, OWNER, CREW_CHIEF (separate with ;)." }),
      f("aliases", "Other names", ["aliases", "aka", "also known as"], { help: "Separate with ;" }),
      f("isPublic", "Public", ["public page"]),
      CANON_F,
      f("notes", "Notes", []),
      f("biography", "Biography (markdown)", ["bio"]),
    ],
    example: [
      { name: "Lee Petty", middleName: "Arnold", birth: "1914-03-14", hometown: "Level Cross, N.C.", roles: "DRIVER; OWNER", canonStatus: "HISTORICAL" },
      { firstName: "Herb", lastName: "Thomas", birth: "1923", roles: "DRIVER", aliases: "Herbert Thomas" },
    ],
  },
  {
    id: "teams",
    label: "Teams",
    group: "Entities",
    description: "One row per team. Matched by name and historical names.",
    fields: [
      f("name", "Team name", ["team", "owner"], { required: true }),
      f("foundedYear", "Founded", ["founded", "first year"]),
      f("closedYear", "Closed", ["closed", "last year"]),
      f("baseLocation", "Base", ["location", "shop", "hometown"]),
      f("owner", "Owner", ["owned by"]),
      CANON_F,
      f("notes", "Notes", []),
      f("history", "Team history (markdown)", []),
    ],
    example: [{ name: "Petty Enterprises", foundedYear: 1949, baseLocation: "Level Cross, N.C.", owner: "Lee Petty" }],
  },
  {
    id: "tracks",
    label: "Tracks & configurations",
    group: "Entities",
    description: "One row per track configuration (repeat the track columns for each layout). Matched by name, historical names and city.",
    fields: [
      f("name", "Track name", ["track", "venue"], { required: true }),
      f("city", "City", ["town"]),
      f("state", "State", ["st"]),
      f("country", "Country", []),
      f("openedYear", "Opened", ["opened"]),
      f("closedYear", "Closed", ["closed"]),
      f("layout", "Configuration name", ["layout", "configuration", "config"]),
      f("lengthMiles", "Length (miles)", ["length", "miles"]),
      f("surface", "Surface", [], { help: "DIRT, PAVED, MIXED, SAND." }),
      f("shape", "Shape", [], { help: "OVAL, TRI_OVAL, ROAD_COURSE, BEACH_ROAD_COURSE, …" }),
      f("banking", "Banking", []),
      f("validFrom", "Configuration from (year)", ["from", "first year"]),
      f("validTo", "Configuration to (year)", ["to", "last year"]),
      CANON_F,
      f("notes", "Notes", []),
    ],
    example: [
      { name: "Darlington Raceway", city: "Darlington", state: "S.C.", openedYear: 1950, layout: "1.25-mile paved oval", lengthMiles: 1.25, surface: "PAVED", shape: "OVAL", validFrom: 1950, validTo: 1952 },
      { name: "Darlington Raceway", city: "Darlington", state: "S.C.", openedYear: 1950, layout: "1.375-mile paved oval", lengthMiles: 1.375, surface: "PAVED", shape: "OVAL", validFrom: 1953 },
    ],
  },
  {
    id: "manufacturers",
    label: "Manufacturers & car models",
    group: "Entities",
    description: "One row per car model (or one row per make with no model).",
    fields: [
      f("name", "Make", ["manufacturer", "make"], { required: true }),
      f("country", "Country", []),
      f("model", "Model", ["car model"]),
      f("firstYear", "Model first year", ["from"]),
      f("lastYear", "Model last year", ["to"]),
    ],
    example: [
      { name: "Hudson", country: "USA", model: "Hornet", firstYear: 1951, lastYear: 1954 },
      { name: "Oldsmobile", country: "USA", model: "Rocket 88", firstYear: 1949, lastYear: 1953 },
    ],
  },
  {
    id: "seasons",
    label: "Seasons & points systems",
    group: "Championship",
    description: "One row per season: status, scheduled races and the points system (named, or defined in the same row).",
    fields: [
      f("year", "Season (year)", ["season"], { required: true }),
      f("status", "Status", [], { help: "PLANNED, IN_PROGRESS, COMPLETE." }),
      f("scheduledRaceCount", "Points races scheduled", ["races", "scheduled races"]),
      ...POINTS_FIELDS,
      f("ownerPointsSystem", "Owner points system name", []),
      CANON_F,
      f("notes", "Notes", []),
      f("summary", "Season summary (markdown)", ["season summary", "recap"]),
    ],
    example: [{ year: 1952, status: "COMPLETE", scheduledRaceCount: 34, pointsSystem: "1952 points", positions: "200, 170, 150, 140, 130, 120, 110, 100, 90, 80", beyondTable: 0, tiebreakers: "MOST_WINS; BEST_FINISH_COUNTBACK" }],
  },
  {
    id: "standings",
    label: "Championship standings (to check)",
    group: "Championship",
    description:
      "Standings as printed in a source. Nothing is stored — standings are always calculated — but every difference from the calculated standings is reported so you can find missing or wrong results.",
    fields: [
      f("season", "Season (year)", ["year"], { required: true }),
      f("championship", "Championship", [], { help: "DRIVER (default) or OWNER." }),
      f("afterRace", "After race", ["after", "round"], { help: "Blank = final standings." }),
      f("position", "Position", ["pos", "rank"], { required: true }),
      f("driver", "Driver", ["name"]),
      f("team", "Team (owners)", ["owner"]),
      f("carNumber", "Car number (owners)", ["car"]),
      f("points", "Points", ["pts"]),
      f("wins", "Wins", []),
    ],
    example: [{ season: 1952, position: 1, driver: "Tim Flock", points: 6858.5, wins: 8 }],
  },
  {
    id: "adjustments",
    label: "Points penalties & adjustments",
    group: "Championship",
    description: "Documented points changes. Each needs a reason.",
    fields: [
      f("season", "Season (year)", ["year"], { required: true }),
      f("championship", "Championship", [], { help: "DRIVER (default) or OWNER." }),
      f("driver", "Driver", []),
      f("team", "Team (owners)", []),
      f("carNumber", "Car number (owners)", []),
      f("race", "From race", ["round"], { help: "Blank = applies to final standings." }),
      f("delta", "Points (+/−)", ["points", "penalty"], { required: true }),
      f("reason", "Reason", [], { required: true }),
    ],
    example: [{ season: 1952, driver: "Herb Thomas", race: 5, delta: -50, reason: "Unapproved carburetor (NASCAR bulletin)" }],
  },
  {
    id: "cautions",
    label: "Cautions",
    group: "Race details",
    description: "One row per caution period. Replaces the itemised cautions of each race in the file.",
    fields: [
      ...RACE_REF,
      f("number", "Caution number", ["no", "#", "caution"]),
      f("startLap", "From lap", ["start lap", "lap"]),
      f("greenLap", "Green on lap", ["green lap", "to lap"]),
      f("laps", "Laps", ["caution laps", "length"]),
      f("reason", "Reason", ["cause"]),
      f("involved", "Drivers involved", ["involved", "cars involved"], { help: "Separate with ;" }),
      f("notes", "Notes", []),
    ],
    example: [{ season: 1952, race: 1, number: 1, startLap: 34, greenLap: 40, reason: "Accident turn 2", involved: "Bob Flock; Fonty Flock" }],
  },
  {
    id: "red_flags",
    label: "Red flags",
    group: "Race details",
    description: "One row per red-flag stoppage. Never counted as caution laps.",
    fields: [...RACE_REF, f("number", "Number", ["no", "#"]), f("lap", "Lap", []), f("durationMinutes", "Minutes", ["duration", "minutes"]), f("reason", "Reason", []), f("notes", "Notes", [])],
    example: [{ season: 1952, race: 1, number: 1, lap: 120, durationMinutes: 25, reason: "Fence repair" }],
  },
  {
    id: "weather",
    label: "Weather & delays",
    group: "Race details",
    description: "One row per race, or one row per weather delay (repeat the race columns). Delay rows replace the race's itemised delays.",
    fields: [
      ...RACE_REF,
      f("weatherOutcome", "Weather outcome", ["outcome"], { help: "AS_SCHEDULED, DELAYED, SHORTENED, DELAYED_AND_SHORTENED, POSTPONED, CANCELLED, OTHER." }),
      f("weather", "Conditions", ["conditions", "weather"]),
      f("rain", "Rain", []),
      f("temperatureF", "Temperature (°F)", ["temp", "temperature"]),
      f("trackConditions", "Track conditions", []),
      f("originalDate", "Originally scheduled", ["original date", "rain date"]),
      f("shortenedReason", "Shortened because", ["shortened reason"]),
      f("weatherDelayCount", "Delays (count)", ["delays"]),
      f("weatherDelayMinutes", "Delay minutes (total)", ["delay total"]),
      f("delayLap", "Delay on lap", ["delay lap"]),
      f("delayMinutes", "Delay minutes", []),
      f("delayReason", "Delay reason", []),
      f("weatherNotes", "Notes", ["notes"]),
    ],
    example: [
      { season: 1952, race: 1, weatherOutcome: "DELAYED", weather: "Overcast, showers", rain: "yes", temperatureF: 58, delayLap: 0, delayMinutes: 45, delayReason: "Rain before the start" },
      { season: 1952, race: 1, delayLap: 150, delayMinutes: 20, delayReason: "Shower" },
    ],
  },
  {
    id: "lap_leaders",
    label: "Lap leaders",
    group: "Race details",
    description: "Laps led per driver, or lead segments (from lap / to lap). Fills laps led on the matching entries. A row with no laps records only that the driver led at least one lap; Most laps = yes names the documented most-laps leader.",
    fields: [...RACE_REF, f("driver", "Driver", ["leader", "name"], { required: true }), f("carNumber", "Car number", ["car", "#"]), f("lapsLed", "Laps led", ["led", "laps"]), f("fromLap", "From lap", ["from"]), f("toLap", "To lap", ["to"]), f("mostLaps", "Led the most laps", ["most laps", "most led"])],
    example: [
      { season: 1952, race: 1, driver: "Lee Petty", fromLap: 1, toLap: 80 },
      { season: 1952, race: 1, driver: "Herb Thomas", fromLap: 81, toLap: 200 },
    ],
  },
  {
    id: "fastest_laps",
    label: "Fastest race laps",
    group: "Race details",
    description: "One row per race: who set the fastest race lap and how fast. Kept separate from pole and from official track records.",
    fields: [...RACE_REF, f("driver", "Driver", ["name"], { required: true }), f("carNumber", "Car number", ["car"]), f("fastestLapTimeSec", "Lap time (sec)", ["time"]), f("fastestLapSpeedMph", "Speed (mph)", ["speed"]), f("fastestLapNumber", "On lap", ["lap"])],
    example: [{ season: 1952, race: 1, driver: "Herb Thomas", fastestLapSpeedMph: 63.2, fastestLapNumber: 142 }],
  },
  {
    id: "content",
    label: "Recaps, season summaries & biographies",
    group: "Writing & continuity",
    description: "Markdown text attached to a race, season, person, team, track or make. Imported as drafts unless you choose to publish.",
    fields: [
      f("kind", "Kind", ["type"], { required: true, help: "RACE_RECAP, SEASON_SUMMARY, BIOGRAPHY, TEAM_HISTORY, TRACK_HISTORY, MANUFACTURER_HISTORY." }),
      f("season", "Season (year)", ["year"]),
      f("race", "Race", ["round"]),
      f("subject", "Person / team / track / make", ["name", "about"]),
      f("title", "Title", []),
      f("body", "Text (markdown)", ["text", "content"], { required: true }),
    ],
    example: [
      { kind: "RACE_RECAP", season: 1952, race: 1, title: "Thomas holds off Petty", body: "Herb Thomas led the final 120 laps…" },
      { kind: "BIOGRAPHY", subject: "Herb Thomas", body: "Herb Thomas was a sawmill operator from Olivia, N.C.…" },
    ],
  },
  {
    id: "divergence",
    label: "Divergence notes",
    group: "Writing & continuity",
    description: "The admin-only alternate-history ledger: where NASCAR Rewritten departs from real history.",
    fields: [
      f("title", "Title", [], { required: true }),
      f("year", "Year", ["season"]),
      f("entityType", "About (Race, Person, Team, Track, Season)", ["entity type"]),
      f("entity", "Which one", ["entity", "subject"], { help: "Race as '1952 / 1' (season / race); otherwise a name." }),
      f("realWorldOutcome", "Real-world outcome", ["real world"]),
      f("alternateOutcome", "NASCAR Rewritten outcome", ["alternate", "rewritten outcome"], { required: true }),
      f("rationale", "Rationale", []),
      f("consequences", "Consequences", []),
      f("status", "Status", [], { help: "ALTERED or INVENTED." }),
    ],
    example: [{ title: "Thomas wins the 1952 opener", year: 1952, entityType: "Race", entity: "1952 / 1", realWorldOutcome: "Lee Petty won", alternateOutcome: "Herb Thomas won", status: "ALTERED" }],
  },
];

// ───────────── converters (rows → bundle) ─────────────

const def = (id: string) => IMPORT_TYPES.find((t) => t.id === id)!;

def("schedule").toBundle = rowBuilder(def("schedule").fields, (row, origin, b, issues, labels) => {
  const r = parseRow(raceSchema, { ...row, ref: row.round ?? row.name }, origin, labels, issues);
  if (r) b.races.push(r);
});
def("results").toBundle = rowBuilder(def("results").fields, (row, origin, b, issues, labels) => {
  const { season, race, ...rest } = row;
  const e = entryFromRow(rest, origin, labels, issues);
  if (e) stub(b, Number(season), String(race), origin).entries.push(e);
});
def("qualifying").toBundle = rowBuilder(def("qualifying").fields, (row, origin, b, issues, labels) => {
  const { season, race, ...rest } = row;
  const e = parseRow(entrySchema, rest, origin, labels, issues);
  if (e) stub(b, Number(season), String(race), origin).qualifying.push(e);
});
def("drivers").toBundle = rowBuilder(def("drivers").fields, (row, origin, b, issues, labels) => {
  if (!row.name && !(row.lastName && String(row.lastName).trim())) {
    issues.push({ level: "error", code: "REQUIRED", message: "Give a full name or at least a last name.", origin });
    return;
  }
  const p = parseRow(personSchema, row, origin, labels, issues);
  if (p) b.people.push(p);
});
def("teams").toBundle = rowBuilder(def("teams").fields, (row, origin, b, issues, labels) => {
  const t = parseRow(teamSchema, row, origin, labels, issues);
  if (t) b.teams.push(t);
});
def("tracks").toBundle = rowBuilder(def("tracks").fields, (row, origin, b, issues, labels) => {
  const { layout, lengthMiles, surface, shape, banking, validFrom, validTo, ...rest } = row;
  const t = parseRow(trackSchema, rest, origin, labels, issues);
  if (!t) return;
  let existing = b.tracks.find((x) => norm(x.name ?? "") === norm(t.name ?? ""));
  if (!existing) {
    b.tracks.push(t);
    existing = t;
  }
  if (layout || lengthMiles) {
    const l = parseRow(layoutSchema, { name: layout ?? null, lengthMiles, surface, shape, banking, validFrom, validTo }, origin, labels, issues);
    if (l) existing.layouts.push(l);
  }
});
def("manufacturers").toBundle = rowBuilder(def("manufacturers").fields, (row, origin, b, issues, labels) => {
  const { model, firstYear, lastYear, ...rest } = row;
  const m = parseRow(manufacturerSchema, rest, origin, labels, issues);
  if (!m) return;
  let existing = b.manufacturers.find((x) => norm(x.name ?? "") === norm(m.name ?? ""));
  if (!existing) {
    b.manufacturers.push(m);
    existing = m;
  }
  if (model) existing.models.push({ name: String(model).trim(), firstYear: firstYear ? Number(firstYear) : null, lastYear: lastYear ? Number(lastYear) : null });
});
def("seasons").toBundle = rowBuilder(def("seasons").fields, (row, origin, b, issues, labels) => {
  const { pointsSystem, positions, beyondTable, distanceBands, distanceBasis, perLap, startBonus, winBonus, ledLapBonus, mostLapsLedBonus, poleBonus, qualifyingPositions, tiebreakers, ...rest } = row;
  const definesRules = [positions, distanceBands, perLap, winBonus, ledLapBonus, mostLapsLedBonus, poleBonus, startBonus, qualifyingPositions].some((v) => v !== undefined && v !== null && String(v).trim() !== "");
  const systemName = pointsSystem ? String(pointsSystem).trim() : definesRules ? `${row.year} points` : null;
  const sObj = parseRow(seasonSchema, { ...rest, driverPointsSystem: systemName }, origin, labels, issues);
  if (!sObj) return;
  b.seasons.push(sObj);
  if (definesRules) {
    const p = parseRow(pointsSystemSchema, { name: systemName, positions, beyondTable, distanceBands, distanceBasis, perLap, startBonus, winBonus, ledLapBonus, mostLapsLedBonus, poleBonus, qualifyingPositions, tiebreakers }, origin, labels, issues);
    if (p) b.pointsSystems.push(p);
  }
});
def("standings").toBundle = rowBuilder(def("standings").fields, (row, origin, b, issues, labels) => {
  const x = parseRow(standingSchema, row, origin, labels, issues);
  if (x) b.standings.push(x);
});
def("adjustments").toBundle = rowBuilder(def("adjustments").fields, (row, origin, b, issues, labels) => {
  const x = parseRow(adjustmentSchema, row, origin, labels, issues);
  if (x) b.adjustments.push(x);
});
def("cautions").toBundle = rowBuilder(def("cautions").fields, (row, origin, b, issues, labels) => {
  const { season, race, ...rest } = row;
  const x = parseRow(cautionSchema, rest, origin, labels, issues);
  if (x) stub(b, Number(season), String(race), origin).cautionList.push(x);
});
def("red_flags").toBundle = rowBuilder(def("red_flags").fields, (row, origin, b, issues, labels) => {
  const { season, race, ...rest } = row;
  const x = parseRow(redFlagSchema, rest, origin, labels, issues);
  if (x) stub(b, Number(season), String(race), origin).redFlags.push(x);
});
def("weather").toBundle = rowBuilder(def("weather").fields, (row, origin, b, issues, labels) => {
  const { season, race, delayLap, delayMinutes, delayReason, ...rest } = row;
  const target = stub(b, Number(season), String(race), origin);
  const w = parseRow(raceSchema.pick({ weatherOutcome: true, weather: true, rain: true, temperatureF: true, trackConditions: true, originalDate: true, shortenedReason: true, weatherDelayCount: true, weatherDelayMinutes: true, weatherNotes: true }), rest, origin, labels, issues);
  if (w) {
    for (const [k, v] of Object.entries(w)) {
      if (v === null) continue;
      const cur = (target as Record<string, unknown>)[k];
      if (cur !== null && cur !== undefined && cur !== v) issues.push({ level: "error", code: "WEATHER_CONFLICT", message: `${labels.get(k) ?? k} is given twice for this race with different values ("${cur}" and "${v}").`, origin });
      else (target as Record<string, unknown>)[k] = v;
    }
  }
  const hasDelay = [delayLap, delayMinutes, delayReason].some((v) => v !== undefined && v !== null && String(v).trim() !== "");
  if (hasDelay) {
    const d = parseRow(delaySchema, { lap: delayLap, durationMinutes: delayMinutes, reason: delayReason }, origin, labels, issues);
    if (d) target.weatherDelays.push(d);
  }
});
def("lap_leaders").toBundle = rowBuilder(def("lap_leaders").fields, (row, origin, b, issues, labels) => {
  const { season, race, ...rest } = row;
  const x = parseRow(leaderSchema, rest, origin, labels, issues);
  if (!x) return;
  if (x.lapsLed === null && (x.fromLap === null) !== (x.toLap === null)) {
    issues.push({ level: "error", code: "REQUIRED", message: "Give both from lap and to lap, or neither.", origin });
    return;
  }
  stub(b, Number(season), String(race), origin).lapLeaders.push(x);
});
def("fastest_laps").toBundle = rowBuilder(def("fastest_laps").fields, (row, origin, b, issues, labels) => {
  const { season, race, driver, carNumber, ...rest } = row;
  const target = stub(b, Number(season), String(race), origin);
  const x = parseRow(raceSchema.pick({ fastestLapTimeSec: true, fastestLapSpeedMph: true, fastestLapNumber: true }), rest, origin, labels, issues);
  if (!x) return;
  if (target.fastestLapDriver) {
    issues.push({ level: "error", code: "DUPLICATE_FASTEST_LAP", message: "More than one fastest lap is given for this race.", origin });
    return;
  }
  Object.assign(target, x, { fastestLapDriver: carNumber ? `${String(driver).trim()} #${String(carNumber).trim()}` : String(driver).trim() });
});
def("content").toBundle = rowBuilder(def("content").fields, (row, origin, b, issues, labels) => {
  const x = parseRow(contentSchema, row, origin, labels, issues);
  if (x) b.content.push(x);
});
def("divergence").toBundle = rowBuilder(def("divergence").fields, (row, origin, b, issues, labels) => {
  const x = parseRow(divergenceSchema, row, origin, labels, issues);
  if (x) b.divergenceNotes.push(x);
});

export const IMPORT_TYPE_BY_ID = new Map(IMPORT_TYPES.map((t) => [t.id, t]));

// ───────────── column mapping ─────────────

const headerKey = (h: string) => norm(h).replace(/\s+/g, "");

/** Best guess of which field each incoming column holds. Unrecognised columns map to "" (ignored). */
export function autoMap(type: ImportTypeDef, headers: string[]): Record<string, string> {
  const lookup = new Map<string, string>();
  for (const fd of type.fields) {
    for (const name of [fd.key, fd.label, ...(fd.synonyms ?? [])]) {
      const k = headerKey(name);
      if (!lookup.has(k)) lookup.set(k, fd.key);
    }
  }
  const used = new Set<string>();
  const out: Record<string, string> = {};
  for (const h of headers) {
    const key = lookup.get(headerKey(h)) ?? "";
    out[h] = key && !used.has(key) ? key : "";
    if (out[h]) used.add(out[h]);
  }
  return out;
}

/** Apply a mapping to raw table rows. */
export function applyMapping(headers: string[], rows: (string | number | boolean | null)[][], mapping: Record<string, string>): Row[] {
  return rows.map((r) => {
    const o: Row = {};
    headers.forEach((h, i) => {
      const k = mapping[h];
      if (k) o[k] = r[i] ?? null;
    });
    return o;
  });
}

/** A whole bundle given as JSON (full-season type). Records origins as JSON paths. */
export function bundleFromJson(data: unknown, file: string): { bundle: Bundle; issues: ImportIssue[] } {
  const r = bundleSchema.safeParse(data);
  if (!r.success) {
    return {
      bundle: emptyBundle(),
      issues: r.error.issues.slice(0, 200).map((i) => ({ level: "error" as const, code: "INVALID_VALUE", message: `${i.path.join(".")}: ${i.message}`, origin: { file, row: null, path: i.path.join(".") } })),
    };
  }
  const b = r.data;
  const mark = (arr: object[], path: string) => arr.forEach((x, i) => origins.set(x, { file, row: null, path: `${path}[${i}]` }));
  mark(b.pointsSystems, "pointsSystems");
  mark(b.seasons, "seasons");
  mark(b.people, "people");
  mark(b.teams, "teams");
  mark(b.tracks, "tracks");
  mark(b.manufacturers, "manufacturers");
  mark(b.races, "races");
  b.races.forEach((race, i) => {
    if (!race.ref) race.ref = race.round !== null ? String(race.round) : race.name;
    mark(race.entries, `races[${i}].entries`);
    mark(race.qualifying, `races[${i}].qualifying`);
    mark(race.cautionList, `races[${i}].cautionList`);
    mark(race.redFlags, `races[${i}].redFlags`);
    mark(race.weatherDelays, `races[${i}].weatherDelays`);
    mark(race.lapLeaders, `races[${i}].lapLeaders`);
  });
  mark(b.adjustments, "adjustments");
  mark(b.standings, "standings");
  mark(b.content, "content");
  mark(b.divergenceNotes, "divergenceNotes");
  return { bundle: b, issues: [] };
}

/** Combine bundles from several files of one import. */
export function mergeBundles(parts: Bundle[]): Bundle {
  const out = emptyBundle();
  for (const p of parts) {
    for (const k of Object.keys(out) as (keyof Bundle)[]) {
      const v = p[k];
      if (Array.isArray(v)) (out[k] as unknown[]).push(...v);
    }
  }
  return out;
}

export interface TableSource {
  headers: string[];
  rows: (string | number | boolean | null)[][];
}

/** Turn a JSON file of a row-based type into a table: an array of objects, or { rows: [...] }. */
export function tableFromJson(data: unknown): TableSource {
  const arr = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as { rows?: unknown }).rows) ? (data as { rows: unknown[] }).rows : null;
  if (!arr) throw new Error("Expected a JSON array of objects (or an object with a \"rows\" array).");
  const headers: string[] = [];
  for (const o of arr) if (o && typeof o === "object") for (const k of Object.keys(o)) if (!headers.includes(k)) headers.push(k);
  const rows = arr.map((o) => headers.map((h) => {
    const v = (o as Record<string, unknown>)[h];
    return v === undefined ? null : Array.isArray(v) ? v.join("; ") : typeof v === "object" && v !== null ? JSON.stringify(v) : (v as string | number | boolean | null);
  }));
  return { headers, rows };
}
