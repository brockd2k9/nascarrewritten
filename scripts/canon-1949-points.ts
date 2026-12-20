/**
 * Research tool for the 1949 approval package (docs/canon/1949). Runs the
 * real statistics engine, with the approved NASCAR Rewritten rules, over the
 * researched 1949 results — in memory. Nothing is read from or written to
 * any database. Usage:
 *   npx tsx scripts/canon-1949-points.ts docs/canon/1949/data/results-researched.json > docs/canon/1949/data/points-rewritten.json
 * The pole, lap-leader, most-laps and DQ facts below are the documented
 * ones in docs/canon/1949/README.md (§7–§8, §12).
 *
 * Inputs reflect decisions Q1–Q7 (Dec 20, 2026; research-final.md §16).
 *
 * Research scenarios (docs/canon/1949/research-final.md): an optional second
 * argument names a JSON file whose keys override the documented inputs —
 * `pole`, `most`, `lead` (per race code), `owners` ("RACE|Driver" → owner,
 * or null to clear) and `nums` ("RACE|Driver" → car number). A scenario is a
 * what-if for review; it never changes the proposed canon.
 */
import { readFileSync } from "node:fs";
import { computeAll } from "@/stats/engine";
import { NASCAR_REWRITTEN_POINTS } from "@/stats/presets";
import type { EntryInput, Outcome, RaceInput } from "@/stats/types";

interface Row {
  pos: number;
  driver: string;
  num: string | null;
  owner: string | null;
  led?: number | null;
}
const data = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as Record<string, Row[]>;
const ORDER = ["CLT", "DAB", "OCC", "LAN", "HAM", "MAR", "HEI", "NWS"];
// Poles won in qualifying (S4). OCC and HAM: no qualifying pole is recorded
// (decision Q5, Dec 20, 2026) — a database start position of 1 is not a
// documented qualifying pole, so no pole bonus is awarded there.
const POLE: Record<string, string | null> = { CLT: "Bob Flock", DAB: "Gober Sosebee", OCC: null, LAN: "Red Byron", HAM: null, MAR: "Curtis Turner", HEI: "Al Bonnell", NWS: "Kenneth Wagner" };
// Documented most-laps leader (null = cannot be established). NWS: from lap counts.
const MOST: Record<string, string | null> = { CLT: "Bill Blair", DAB: "Gober Sosebee", OCC: "Bob Flock", LAN: null, HAM: "Glenn Dunaway", MAR: "Red Byron", HEI: "Lee Petty", NWS: null };
// Documented lap leaders and whether the list is complete (S10; decisions
// Q2 and Q3, Dec 20, 2026). LAN and HEI stay incomplete: Langhorne's
// leaders conflict, and Al Bonnell's 4 laps at Heidelberg are disputed.
const LEAD: Record<string, [string[], boolean]> = {
  CLT: [["Bob Flock", "Bill Blair", "Jim Roper", "Glenn Dunaway"], true],
  DAB: [["Gober Sosebee", "Red Byron"], true],
  OCC: [["Bob Flock"], true],
  LAN: [["Bob Flock", "Curtis Turner"], false],
  HAM: [["Glenn Dunaway", "Jack White"], true],
  MAR: [["Curtis Turner", "Fonty Flock", "Red Byron"], true],
  HEI: [["Lee Petty"], false],
  NWS: [["Bob Flock", "Bill Blair"], true],
};
const DQ = new Set(["CLT|Glenn Dunaway"]);
interface Scenario {
  name?: string;
  pole?: Record<string, string | null>;
  most?: Record<string, string | null>;
  lead?: Record<string, [string[], boolean]>;
  owners?: Record<string, string | null>;
  nums?: Record<string, string | null>;
}
const scenario: Scenario = process.argv[3] ? (JSON.parse(readFileSync(process.argv[3], "utf8")) as Scenario) : {};
Object.assign(POLE, scenario.pole ?? {});
Object.assign(MOST, scenario.most ?? {});
Object.assign(LEAD, scenario.lead ?? {});
const ownerName = (o: string | null) => {
  if (!o) return null;
  const m = o.match(/\(([^)]+)\)\s*$/);
  return (m ? m[1]! : o).trim();
};
const races: RaceInput[] = [];
const entries: EntryInput[] = [];
ORDER.forEach((code, i) => {
  const rows = data[code]!;
  const id = (d: string) => `${code}:${d}`;
  // Full per-car lap counts exist only for North Wilkesboro; elsewhere the
  // documented counts (ledLaps) are partial, so the engine is not given
  // counts that would read every other car as 0.
  const ledCounts = rows.some((r) => r.led !== null && r.led !== undefined);
  races.push({
    id: code, seasonId: "1949", round: i + 1, sequence: i + 1, trackId: code, layoutId: null, status: "COMPLETED", published: true,
    countsForPoints: true, countsForWins: true, countsForStats: true, pointsRulesOverride: null,
    scheduledLaps: ledCounts ? 200 : null, actualLaps: ledCounts ? 200 : null, scheduledDistanceMiles: null, actualDistanceMiles: null,
    cautions: null, cautionLaps: null, leadChanges: null, leaders: null, marginLaps: null, marginSeconds: null, averageSpeedMph: null,
    weatherOutcome: null, weatherDelayCount: null, weatherDelayMinutes: null, delays: [], cautionDetails: [], redFlagDetails: [], leadSegments: [],
    poleEntryId: POLE[code] ? id(POLE[code]!) : null, poleNotAwarded: false, poleMethod: "QUALIFYING",
    mostLapsLedEntryId: MOST[code] ? id(MOST[code]!) : null, lapLeadersComplete: LEAD[code]![1],
    fastestLap: null, dataStatus: {},
  });
  for (const r of rows) {
    const d = String(r.driver).replace("Dunnaway", "Dunaway");
    const dq = DQ.has(`${code}|${d}`);
    const key = `${code}|${d}`;
    const owner = scenario.owners && key in scenario.owners ? scenario.owners[key]! : ownerName(r.owner);
    const num = scenario.nums && key in scenario.nums ? scenario.nums[key]! : (r.num ?? null);
    entries.push({
      id: id(d), raceId: code, driverId: d, teamId: owner, carNumber: num, manufacturerId: null,
      outcome: (dq ? "DISQUALIFIED" : "UNKNOWN") as Outcome,
      qualifyingPosition: null, qualifyingSpeedMph: null, startPosition: null, finishPosition: r.pos,
      lapsCompleted: null, lapsLed: ledCounts ? Number(r.led ?? 0) : null,
      ledLap: LEAD[code]![0].includes(d) ? true : null,
      prizeMoney: null, pointsEligible: true,
    });
  }
});
const o = computeAll({ seriesId: "cup", seasons: [{ id: "1949", year: 1949, seriesId: "cup", complete: true, driverRules: NASCAR_REWRITTEN_POINTS, ownerRules: null, adjustments: [] }], races, entries });
const fin = (c: "DRIVER" | "OWNER") => o.standings.filter((s) => s.championship === c && s.isFinal).sort((a, b) => a.position - b.position);
const unownedPts = o.entryStats.filter((e) => !e.teamId || !e.carNumber).reduce((s, e) => s + (e.driverPoints ?? 0), 0);
const unowned = o.entryStats.filter((e) => (!e.teamId || !e.carNumber) && (e.driverPoints ?? 0) > 0).map((e) => ({ entry: e.entryId, num: e.carNumber, pts: e.driverPoints }));
console.log(JSON.stringify({
  scenario: scenario.name ?? "documented inputs (proposed canon)",
  note: "Calculated by scripts/canon-1949-points.ts with NASCAR_REWRITTEN_POINTS (S1–S10). Not archive data.",
  inputs: { pole: POLE, mostLapsLed: MOST, lapLeaders: LEAD, disqualified: [...DQ] },
  drivers: fin("DRIVER").map((s) => ({ pos: s.position, who: s.subjectKey, pts: s.points, max: s.maxPoints, wins: s.wins, poles: s.poles, starts: s.starts, tied: s.tied, tb: s.tiebreak })),
  owners: fin("OWNER").map((s) => ({ pos: s.position, who: s.subjectKey, pts: s.points, max: s.maxPoints, wins: s.wins, starts: s.starts, tied: s.tied, tb: s.tiebreak })),
  unownedPts, unowned,
  entries: o.entryStats.map((e) => ({ id: e.entryId, pts: e.driverPoints, max: e.driverMaxPoints })),
  issues: o.raceStats.map((r) => ({ race: r.raceId, issues: r.issues.map((i) => `${i.level}:${i.code}`), lapsLedGaps: r.completeness.LAPS_LED.gaps })),
}, null, 1));
