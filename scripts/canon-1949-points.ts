/**
 * Research tool for the 1949 approval package (docs/canon/1949). Runs the
 * real statistics engine, with the approved NASCAR Rewritten rules, over the
 * researched 1949 results — in memory. Nothing is read from or written to
 * any database. Usage:
 *   npx tsx scripts/canon-1949-points.ts docs/canon/1949/data/results-researched.json > docs/canon/1949/data/points-rewritten.json
 * The pole, lap-leader, most-laps and DQ facts below are the documented
 * ones in docs/canon/1949/README.md (§7–§8, §12).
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
const POLE: Record<string, string> = { CLT: "Bob Flock", DAB: "Gober Sosebee", OCC: "Bob Flock", LAN: "Red Byron", HAM: "Glenn Dunaway", MAR: "Curtis Turner", HEI: "Al Bonnell", NWS: "Kenneth Wagner" };
// Documented most-laps leader (null = cannot be established). NWS: from lap counts.
const MOST: Record<string, string | null> = { CLT: "Bill Blair", DAB: "Gober Sosebee", OCC: "Bob Flock", LAN: null, HAM: "Glenn Dunaway", MAR: "Red Byron", HEI: "Lee Petty", NWS: null };
const LEAD: Record<string, [string[], boolean]> = {
  CLT: [["Bob Flock", "Bill Blair", "Jim Roper", "Glenn Dunaway"], false],
  DAB: [["Gober Sosebee", "Red Byron"], true],
  OCC: [["Bob Flock"], false],
  LAN: [["Bob Flock", "Curtis Turner"], false],
  HAM: [["Glenn Dunaway", "Jack White"], false],
  MAR: [["Curtis Turner", "Fonty Flock", "Red Byron"], true],
  HEI: [["Lee Petty"], false],
  NWS: [["Bob Flock", "Bill Blair"], true],
};
const DQ = new Set(["CLT|Glenn Dunaway"]);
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
  const ledCounts = rows.some((r) => r.led !== null && r.led !== undefined);
  races.push({
    id: code, seasonId: "1949", round: i + 1, sequence: i + 1, trackId: code, layoutId: null, status: "COMPLETED", published: true,
    countsForPoints: true, countsForWins: true, countsForStats: true, pointsRulesOverride: null,
    scheduledLaps: ledCounts ? 200 : null, actualLaps: ledCounts ? 200 : null, scheduledDistanceMiles: null, actualDistanceMiles: null,
    cautions: null, cautionLaps: null, leadChanges: null, leaders: null, marginLaps: null, marginSeconds: null, averageSpeedMph: null,
    weatherOutcome: null, weatherDelayCount: null, weatherDelayMinutes: null, delays: [], cautionDetails: [], redFlagDetails: [], leadSegments: [],
    poleEntryId: id(POLE[code]!), poleNotAwarded: false, poleMethod: "QUALIFYING",
    mostLapsLedEntryId: MOST[code] ? id(MOST[code]!) : null, lapLeadersComplete: LEAD[code]![1],
    fastestLap: null, dataStatus: {},
  });
  for (const r of rows) {
    const d = String(r.driver).replace("Dunnaway", "Dunaway");
    const dq = DQ.has(`${code}|${d}`);
    const owner = ownerName(r.owner);
    entries.push({
      id: id(d), raceId: code, driverId: d, teamId: owner, carNumber: r.num ?? null, manufacturerId: null,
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
  note: "Calculated by scripts/canon-1949-points.ts with NASCAR_REWRITTEN_POINTS (S1–S10). Not archive data.",
  inputs: { pole: POLE, mostLapsLed: MOST, lapLeaders: LEAD, disqualified: [...DQ] },
  drivers: fin("DRIVER").map((s) => ({ pos: s.position, who: s.subjectKey, pts: s.points, max: s.maxPoints, wins: s.wins, poles: s.poles, starts: s.starts, tied: s.tied, tb: s.tiebreak })),
  owners: fin("OWNER").map((s) => ({ pos: s.position, who: s.subjectKey, pts: s.points, max: s.maxPoints, wins: s.wins, starts: s.starts, tied: s.tied, tb: s.tiebreak })),
  unownedPts, unowned,
  entries: o.entryStats.map((e) => ({ id: e.entryId, pts: e.driverPoints, max: e.driverMaxPoints })),
  issues: o.raceStats.map((r) => ({ race: r.raceId, issues: r.issues.map((i) => `${i.level}:${i.code}`), lapsLedGaps: r.completeness.LAPS_LED.gaps })),
}, null, 1));
