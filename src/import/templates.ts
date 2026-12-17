import { toCsv } from "./csv";
import { IMPORT_TYPE_BY_ID, IMPORT_TYPES, type ImportTypeDef } from "./registry";

/**
 * Downloadable templates, generated from the type registry so they always
 * match what the importer accepts. Example values are placeholders showing
 * the format; replace them with the source's data.
 */

export function csvTemplate(type: ImportTypeDef): string {
  const headers = type.fields.map((f) => f.label);
  const rows = type.example.map((ex) => type.fields.map((f) => {
    const v = ex[f.key];
    return v === undefined || v === null ? "" : typeof v === "boolean" ? (v ? "yes" : "no") : v;
  }));
  return toCsv(headers, rows);
}

export function jsonTemplate(type: ImportTypeDef): string {
  if (type.id === "season") return JSON.stringify(SEASON_TEMPLATE, null, 2) + "\n";
  const rows = type.example.map((ex) => Object.fromEntries(type.fields.map((f) => [f.key, ex[f.key] ?? null])));
  return JSON.stringify(rows, null, 2) + "\n";
}

/** "results.csv", "season.json" … → file contents. */
export function templateFile(file: string): { body: string; contentType: string } | null {
  const m = /^([a-z_]+)\.(csv|json)$/.exec(file);
  if (!m) return null;
  const type = IMPORT_TYPE_BY_ID.get(m[1]!);
  if (!type) return null;
  if (m[2] === "csv") {
    if (type.id === "season") return null;
    return { body: csvTemplate(type), contentType: "text/csv; charset=utf-8" };
  }
  return { body: jsonTemplate(type), contentType: "application/json; charset=utf-8" };
}

export const TEMPLATE_TYPES = IMPORT_TYPES;

/**
 * The full-season JSON format. Every section is optional; references to
 * people, teams, tracks and makes are written as in the source and matched
 * during review ("id:…" or "slug:…" pins an existing record).
 */
export const SEASON_TEMPLATE = {
  format: "nascar-rewritten-import",
  version: 1,
  pointsSystems: [
    { name: "Example points", positions: [50, 45, 40, 35, 30], beyondTable: 0, ledLapBonus: 0, mostLapsLedBonus: 0, tiebreakers: ["MOST_WINS", "BEST_FINISH_COUNTBACK"] },
  ],
  seasons: [
    { year: 1975, status: "COMPLETE", driverPointsSystem: "Example points", ownerPointsSystem: "Example points", scheduledRaceCount: 1, canonStatus: null, notes: null, summaryTitle: "The 1975 season", summary: "Season summary text (Markdown)." },
  ],
  people: [{ name: "First Last", birth: "1940-05-01", hometown: "Town, State", roles: ["DRIVER"], aliases: ["Nickname Last"], canonStatus: null, biography: null }],
  teams: [{ name: "Team Name", foundedYear: 1960, owner: "Owner Name", baseLocation: "Town, State", canonStatus: null }],
  tracks: [{ name: "Example Speedway", city: "Town", state: "ST", openedYear: 1950, layouts: [{ name: "Oval", lengthMiles: 0.5, surface: "PAVED", shape: "OVAL", validFrom: 1950, validTo: null }] }],
  manufacturers: [{ name: "Make", models: [{ name: "Model", firstYear: 1974, lastYear: 1977 }] }],
  races: [
    {
      season: 1975,
      round: 1,
      name: "Example 200",
      date: "1975-02-16",
      track: "Example Speedway",
      layout: "Oval",
      type: "POINTS",
      status: "COMPLETED",
      scheduledLaps: 200,
      actualLaps: 200,
      scheduledDistanceMiles: 100,
      averageSpeedMph: null,
      attendance: null,
      cautions: 1,
      cautionLaps: 5,
      leaders: 1,
      leadChanges: 0,
      weatherOutcome: "AS_SCHEDULED",
      weather: "Clear",
      fastestLapDriver: "First Last",
      fastestLapTimeSec: 20.1,
      fastestLapNumber: 50,
      canonStatus: null,
      recapTitle: "Race recap title",
      recap: "Race recap text (Markdown).",
      entries: [
        { finish: 1, start: 1, carNumber: "1", driver: "First Last", team: "Team Name", make: "Make", model: "Model", laps: 200, lapsLed: 200, status: "Running", reason: null, prizeMoney: 1000, points: 50 },
      ],
      qualifying: [],
      cautionList: [{ startLap: 100, greenLap: 105, reason: "Debris", involved: [] }],
      redFlags: [],
      weatherDelays: [],
      lapLeaders: [{ driver: "First Last", fromLap: 1, toLap: 200 }],
      dataStatus: { RESULTS: "VERIFIED" },
    },
  ],
  adjustments: [],
  standings: [{ season: 1975, championship: "DRIVER", position: 1, driver: "First Last", points: 50, wins: 1 }],
  content: [],
  divergenceNotes: [],
};
