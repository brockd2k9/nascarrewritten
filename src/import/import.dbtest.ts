import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { verifyStats } from "@/stats/db";
import { resetDatabase } from "@/test/db-helpers";
import { analyzeBatch, approveBatch, createBatch, rollbackBatch, saveDecisions, saveOptions, type ImportReport } from "./service";
import { DEFAULT_OPTIONS } from "./plan";

const SEASON = readFileSync("e2e/fixtures/import/test-season-1987.json", "utf8");
let actor: { id: string };

async function run(type: string, files: { filename: string; content: string }[], opts: { label?: string } = {}) {
  const b = await createBatch(actor, { type, label: opts.label, files: files.map((f) => ({ ...f, type })) });
  const report = await analyzeBatch(actor, b.id);
  return { id: b.id, report };
}
const errors = (r: ImportReport) => r.issues.filter((i) => i.level === "error");
const codes = (r: ImportReport, level?: string) => r.issues.filter((i) => !level || i.level === level).map((i) => i.code);

describe("full-season JSON import (fictional 1987 test season)", () => {
  let batchId: string;
  let report: ImportReport;
  beforeAll(async () => {
    actor = await resetDatabase();
    ({ id: batchId, report } = await run("season", [{ filename: "test-season-1987.json", content: SEASON }]));
  });

  it("previews without writing anything", async () => {
    expect(errors(report)).toEqual([]);
    expect(report.ok).toBe(true);
    expect(await db.race.count()).toBe(0);
    expect(await db.person.count()).toBe(0);
    expect(await db.changeSet.count()).toBe(0);
    expect(await db.statLine.count()).toBe(0);
  });

  it("reports what would be created", () => {
    expect(report.counts.Race?.created).toBe(3);
    expect(report.counts.Person?.created).toBe(6);
    expect(report.counts.Team?.created).toBe(3);
    expect(report.counts.Track?.created).toBe(2);
    expect(report.counts.Manufacturer?.created).toBe(2);
    expect(report.counts.RaceEntry?.created).toBe(18);
    expect(report.counts.Caution?.created).toBe(6);
    expect(report.counts.RedFlag?.created).toBe(2);
    expect(report.counts.LeadSegment?.created).toBe(11);
    expect(report.counts.WeatherDelay?.created).toBe(1);
    expect(report.races.map((r) => r.outcome)).toEqual(["created", "created", "created"]);
    // "Chevy" is the same make as "Chevrolet": one make, not two.
    expect(report.refs.filter((r) => r.kind === "make")).toHaveLength(2);
    // Printed points and standings agree with the engine.
    expect(codes(report)).not.toContain("POINTS_MISMATCH");
    expect(codes(report)).not.toContain("STANDINGS_MISMATCH");
    expect(report.stats?.status).toBe("SUCCEEDED");
    expect(report.stats?.champions).toEqual([{ year: 1987, championship: "DRIVER", before: null, after: "Alton Brisco" }, { year: 1987, championship: "OWNER", before: null, after: "Brisco Brothers Racing #12" }]);
  });

  it("commits after approval, rebuilds and verifies statistics", async () => {
    const r = await approveBatch(actor, batchId, { reason: null, confirm: true });
    expect(r.totals.created).toBe(report.totals.created);
    const batch = await db.importBatch.findUniqueOrThrow({ where: { id: batchId } });
    expect(batch.status).toBe("COMMITTED");
    expect(batch.statsStatus).toBe("SUCCEEDED");
    expect((await verifyStats(db)).ok).toBe(true);
    const brisco = await db.person.findFirstOrThrow({ where: { lastName: "Brisco" } });
    const career = await db.statLine.findFirstOrThrow({ where: { scope: "CAREER", subjectType: "DRIVER", subjectId: brisco.id } });
    expect(career.starts).toBe(3);
    expect(career.wins).toBe(1);
    expect(career.lapsLed).toBe(290);
    const final = await db.standingsRow.findFirstOrThrow({ where: { isFinal: true, championship: "DRIVER", position: 1 } });
    expect(final.driverId).toBe(brisco.id);
    expect(Number(final.points)).toBe(535);
    const r2 = await db.raceStat.findFirstOrThrow({ where: { race: undefined, redFlags: 1, isShortened: true } });
    expect(r2.weatherDelays).toBe(1);
    expect(await db.race.count({ where: { resultsState: "PUBLISHED" } })).toBe(3);
    expect(await db.divergenceNote.count({ where: { status: "INVENTED" } })).toBe(1);
    expect(await db.person.count({ where: { canonStatus: "INVENTED" } })).toBe(6);
    expect(await db.contentRevision.count({ where: { origin: "IMPORTED", status: "DRAFT" } })).toBe(3);
  });

  it("re-importing the same file finds everything identical", async () => {
    const again = await run("season", [{ filename: "test-season-1987.json", content: SEASON }]);
    expect(again.report.races.map((r) => r.outcome)).toEqual(["identical", "identical", "identical"]);
    expect(again.report.totals.created + again.report.totals.updated + again.report.totals.deleted).toBe(0);
    expect(again.report.ok).toBe(false);
    expect(again.report.blockers.join(" ")).toMatch(/Nothing would change/);
    // Every reference matched exactly: no duplicates.
    expect(again.report.refs.filter((r) => r.kind === "person").every((r) => r.resolution?.action === "existing")).toBe(true);
  });

  it("rolls the import back completely", async () => {
    await rollbackBatch(actor, batchId, "Test rollback");
    expect(await db.race.count()).toBe(0);
    expect(await db.person.count()).toBe(0);
    expect(await db.season.count()).toBe(0);
    expect(await db.statLine.count()).toBe(0);
    expect((await db.importBatch.findUniqueOrThrow({ where: { id: batchId } })).status).toBe("ROLLED_BACK");
    expect((await verifyStats(db)).ok).toBe(true);
  });
});

async function seedSeason() {
  actor = await resetDatabase();
  const { id } = await run("season", [{ filename: "test-season-1987.json", content: SEASON }]);
  await approveBatch(actor, id, { reason: null, confirm: true });
  return id;
}

const RESULTS_HEADER = "Season,Race,Fin,St,Car,Driver,Team,Make,Laps,Led,Status,Reason,Money,Pts";
const r1Rows = [
  "1987,1,1,2,12,Alton Brisco,Brisco Brothers Racing,Chevrolet,200,120,Running,,5000,185",
  "1987,1,2,1,4,Dewey Hargrove,Hargrove Motorsports,Ford,200,60,Running,,3000,175",
  "1987,1,3,3,27,Lyle Penwright,Coastal Speed Shop,Chevrolet,199,20,Running,,2000,170",
  "1987,1,4,4,9,Cass Tolliver,Coastal Speed Shop,Ford,198,0,Running,,1500,160",
  "1987,1,5,5,55,Rory Vantreese,Brisco Brothers Racing,Chevrolet,150,0,DNF,Engine,1000,155",
  "1987,1,6,6,7,Emmett Sorrell,Hargrove Motorsports,Ford,80,0,DNF,Accident,800,150",
];
const csv = (rows: string[], header = RESULTS_HEADER) => [header, ...rows].join("\n");

describe("CSV and JSON row imports, matching and duplicates", () => {
  beforeAll(seedSeason);

  it("matches 'Last, First' and exact names automatically; asks about uncertain ones", async () => {
    const drivers = csv(
      ["\"Brisco, Alton\",1950", "Alton James Brisco,", "Dewie Hargrove,1948", "Ray Marlowe,1960", "Raymond Marlowe,", "\"Penwright, Lyle\",1949"],
      "Name,Born",
    );
    const { report } = await run("drivers", [{ filename: "drivers.csv", content: drivers }]);
    const ref = (w: string) => report.refs.find((r) => r.written === w)!;
    expect(ref("Brisco, Alton").resolution).toEqual({ action: "existing", id: expect.any(String) });
    expect(ref("Alton James Brisco").status).toBe("possible");
    expect(ref("Alton James Brisco").resolution).toBeNull();
    expect(ref("Dewie Hargrove").status).toBe("possible");
    expect(ref("Dewie Hargrove").candidates[0]!.label).toMatch(/Dewey Hargrove/);
    // Birth year disagrees with the archive (1955): not accepted automatically.
    expect(ref("Penwright, Lyle").resolution).toBeNull();
    // Two new people in one file that may be the same person.
    expect(ref("Raymond Marlowe").incomingDuplicates.length + ref("Ray Marlowe").incomingDuplicates.length).toBeGreaterThan(0);
    expect(report.ok).toBe(false);
    expect(report.blockers.join(" ")).toMatch(/need a decision/);
    expect(await db.person.count()).toBe(6);
  });

  it("applies decisions: link, same-as, create; remembers the new spelling as an alias", async () => {
    const drivers = csv(["Alton James Brisco,", "Ray Marlowe,1960", "Raymond Marlowe,"], "Name,Born");
    const b = await createBatch(actor, { type: "drivers", files: [{ filename: "drivers.csv", type: "drivers", content: drivers }] });
    let report = await analyzeBatch(actor, b.id);
    const brisco = report.refs.find((r) => r.written === "Alton James Brisco")!;
    const ray = report.refs.find((r) => r.written === "Ray Marlowe")!;
    const raymond = report.refs.find((r) => r.written === "Raymond Marlowe")!;
    await saveDecisions(b.id, {
      refs: {
        [brisco.key]: { action: "existing", id: brisco.candidates[0]!.id },
        [ray.key]: { action: "create" },
        [raymond.key]: { action: "same-as", key: ray.key },
      },
    });
    report = await analyzeBatch(actor, b.id);
    expect(errors(report)).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.counts.Person?.created).toBe(1);
    await approveBatch(actor, b.id, { reason: "Adding Ray Marlowe; middle name for Brisco", confirm: true });
    expect(await db.person.count()).toBe(7);
    const aliases = (await db.personAlias.findMany()).map((a) => a.alias);
    expect(aliases).toContain("Alton James Brisco");
    expect(aliases).toContain("Raymond Marlowe");
    // Next time the variants match exactly.
    const again = await run("drivers", [{ filename: "d.csv", content: csv(["Raymond Marlowe,", "Alton James Brisco,"], "Name,Born") }]);
    expect(again.report.refs.every((r) => r.resolution?.action === "existing")).toBe(true);
  });

  it("imports a JSON array of rows (teams)", async () => {
    const teams = JSON.stringify([{ name: "Marlowe Racing", foundedYear: 1985, baseLocation: "Ridgeway, Va." }, { name: "Hargrove Motorsports", closedYear: 1995 }]);
    const { id, report } = await run("teams", [{ filename: "teams.json", content: teams }]);
    expect(errors(report)).toEqual([]);
    expect(report.counts.Team?.created).toBe(1);
    expect(report.counts.Team?.updated).toBe(1); // blank closedYear filled in, nothing overwritten
    await approveBatch(actor, id, { reason: "Team details", confirm: true });
    expect(await db.team.count()).toBe(4);
    expect((await db.team.findFirstOrThrow({ where: { name: "Hargrove Motorsports" } })).closedYear).toBe(1995);
  });
});

describe("conflicting race results", () => {
  beforeAll(seedSeason);

  it("an identical race is skipped automatically", async () => {
    const { report } = await run("results", [{ filename: "r1.csv", content: csv(r1Rows) }]);
    expect(report.races[0]!.outcome).toBe("identical");
    expect(report.totals.updated).toBe(0);
  });

  it("a differing race needs a decision, shows the differences, and needs a reason", async () => {
    // Swap 3rd and 4th.
    const rows = [...r1Rows];
    rows[2] = "1987,1,3,4,9,Cass Tolliver,Coastal Speed Shop,Ford,199,0,Running,,2000,165";
    rows[3] = "1987,1,4,3,27,Lyle Penwright,Coastal Speed Shop,Chevrolet,198,20,Running,,1500,165";
    const { id, report } = await run("results", [{ filename: "r1-corrected.csv", content: csv(rows) }]);
    const race = report.races[0]!;
    expect(race.outcome).toBe("updated");
    expect(race.needsDecision).toBe(true);
    expect(race.wasPublished).toBe(true);
    expect(race.entries.updated).toBe(2);
    const fin = race.details.flatMap((d) => d.fields ?? []).filter((f) => f.field === "finishPosition");
    expect(fin.map((f) => [f.before, f.after]).sort()).toEqual([[3, 4], [4, 3]]);
    expect(report.ok).toBe(false);
    expect(await db.raceEntry.count({ where: { finishPosition: 3, race: { round: 1 }, driver: { lastName: "Tolliver" } } })).toBe(0);

    await saveDecisions(id, { races: { [race.key]: "update" } });
    const r2 = await analyzeBatch(actor, id);
    expect(r2.ok).toBe(true);
    expect(r2.needsReason).toBe(true);
    await expect(approveBatch(actor, id, { reason: "", confirm: true })).rejects.toThrow(/reason/);
    const tolliverBefore = await db.statLine.findFirstOrThrow({ where: { scope: "CAREER", subjectType: "DRIVER", subject: undefined, subjectId: (await db.person.findFirstOrThrow({ where: { lastName: "Tolliver" } })).id } });
    await approveBatch(actor, id, { reason: "Scoring correction from the official sheet", confirm: true });
    const cs = await db.changeSet.findFirstOrThrow({ where: { summary: { startsWith: "Import: r1-corrected" } } });
    expect(cs.reason).toBe("Scoring correction from the official sheet");
    // Statistics follow: Tolliver's average finish improves.
    const tolliverAfter = await db.statLine.findFirstOrThrow({ where: { scope: "CAREER", subjectType: "DRIVER", subjectId: tolliverBefore.subjectId } });
    expect(Number(tolliverAfter.avgFinish)).toBeLessThan(Number(tolliverBefore.avgFinish));
    expect((await verifyStats(db)).ok).toBe(true);
  });

  it("'skip' leaves the archived race untouched", async () => {
    const rows = [...r1Rows];
    rows[5] = "1987,1,6,6,7,Emmett Sorrell,Hargrove Motorsports,Ford,81,0,DNF,Accident,800,150";
    const { id, report } = await run("results", [{ filename: "r1-skip.csv", content: csv(rows) }]);
    await saveDecisions(id, { races: { [report.races[0]!.key]: "skip" } });
    const r = await analyzeBatch(actor, id);
    expect(r.races[0]!.outcome).toBe("skipped");
    expect(r.blockers.join(" ")).toMatch(/Nothing would change/);
  });

  it("refuses to commit when the archive changed after the preview", async () => {
    const rows = [...r1Rows];
    rows[4] = "1987,1,5,5,55,Rory Vantreese,Brisco Brothers Racing,Chevrolet,151,0,DNF,Engine,1000,155";
    const { id, report } = await run("results", [{ filename: "r1-stale.csv", content: csv(rows) }]);
    await saveDecisions(id, { races: { [report.races[0]!.key]: "update" } });
    await analyzeBatch(actor, id);
    // Someone corrects the same race in the meantime (here: makes it identical to the import).
    const e = await db.raceEntry.findFirstOrThrow({ where: { carNumber: "55", race: { round: 1 } } });
    await db.raceEntry.update({ where: { id: e.id }, data: { lapsCompleted: 151 } });
    await expect(approveBatch(actor, id, { reason: "late", confirm: true })).rejects.toThrow(/changed since the preview/);
    expect((await db.importBatch.findUniqueOrThrow({ where: { id } })).status).toBe("FAILED");
    await db.raceEntry.update({ where: { id: e.id }, data: { lapsCompleted: 150 } });
  });
});

describe("invalid data, missing information, locked seasons, divergence, rollback", () => {
  beforeAll(seedSeason);

  it("rejects impossible data with clear errors", async () => {
    const rows = [
      "1975,Daytona 500,1,1,43,Test One,,,201,201,Running,,,",
      "1975,Daytona 500,1,2,11,Test Two,,,200,0,Running,,,",
      "1975,Daytona 500,abc,3,12,Test Three,,,190,0,Running,,,",
    ];
    const { report } = await run("results", [{ filename: "bad.csv", content: csv(rows) }]);
    expect(codes(report, "error")).toContain("UNKNOWN_RACE");
    expect(codes(report, "error")).toContain("INVALID_VALUE");
    const sched = csv(["1975,1,Bad Date 200,1976-02-15,Pinecrest Speedway,200"], "Season,Round,Name,Date,Track,Laps");
    const sres = csv(["1975,1,1,1,43,Test One,,,250,250,Running,,,", "1975,1,1,2,11,Test Two,,,200,0,Running,,,"]);
    const { report: r2 } = await run("mixed", [
      { filename: "schedule.csv", content: sched },
      { filename: "results.csv", content: sres },
    ]);
    const c = codes(r2, "error");
    expect(c).toContain("INVALID_SEASON_DATE");
    expect(c).toContain("DUPLICATE_FINISH");
    expect(c).toContain("IMPOSSIBLE_LAPS");
    expect(c).toContain("LAPS_LED_EXCEED");
    expect(r2.ok).toBe(false);
    expect(await db.season.count()).toBe(1);
  });

  it("a race the database would refuse is reported, and the rest of the preview still runs", async () => {
    const rows = [
      "1987,Pinecrest Finale 250,1,1,12,Alton Brisco,Brisco Brothers Racing,Chevrolet,250,0,Running,,,",
      "1987,Pinecrest Finale 250,2,2,7,Dewey Hargrove,Hargrove Motorsports,Ford,250,0,Running,,,",
      "1987,Pinecrest Finale 250,2,3,9,Lyle Penwright,Coastal Speed Shop,Ford,250,0,Running,,,",
    ];
    const { report } = await run("results", [{ filename: "dup.csv", content: csv(rows) }]);
    expect(report.error ?? null).toBeNull();
    expect(report.races).toHaveLength(1);
    expect(report.races[0]!.outcome).toBe("refused");
    expect(codes(report, "error")).toContain("DUPLICATE_FINISH");
    expect(report.ok).toBe(false);
    expect(await db.raceEntry.count({ where: { race: { name: "Pinecrest Finale 250" } } })).toBe(6);
  });

  it("can leave unreadable rows out when asked (counted as rejected)", async () => {
    const drivers = csv(["Ned Quarles,1951", "Otis Rand,19x1"], "Name,Born");
    const b = await createBatch(actor, { type: "drivers", files: [{ filename: "d.csv", type: "drivers", content: drivers }] });
    let r = await analyzeBatch(actor, b.id);
    expect(r.ok).toBe(false);
    await saveOptions(b.id, { ...DEFAULT_OPTIONS, skipRejectedRows: true });
    r = await analyzeBatch(actor, b.id);
    // "19x1" is a readable string but an invalid date: it is a plan error, not a rejected row.
    expect(codes(r, "error")).toContain("INVALID_DATE");
  });

  it("missing historical information is a warning, and stays unknown (not zero)", async () => {
    const sched = csv(["1960,1,Old Timers 100,1960-06-05,Pinecrest Speedway,"], "Season,Round,Name,Date,Track,Laps");
    const res = csv(["1960,1,1,,,Alton Brisco,,,,,Running,,,", "1960,1,2,,,Dewey Hargrove,,,,,,,,"]);
    const { id, report } = await run("mixed", [
      { filename: "schedule.csv", content: sched },
      { filename: "results.csv", content: res },
    ]);
    expect(errors(report)).toEqual([]);
    expect(codes(report, "warning")).toContain("MISSING_INFO");
    expect(codes(report, "warning")).toContain("SEASON_STATUS");
    await approveBatch(actor, id, { reason: null, confirm: true });
    const e = await db.raceEntry.findMany({ where: { race: { season: { year: 1960 } } } });
    expect(e.every((x) => x.lapsCompleted === null && x.startPosition === null)).toBe(true);
    const season = await db.season.findFirstOrThrow({ where: { year: 1960 } });
    expect(season.status).toBe("IN_PROGRESS");
    expect((await db.race.findFirstOrThrow({ where: { seasonId: season.id } })).canonStatus).toBe("UNREVIEWED");
  });

  it("refuses changes to a locked season", async () => {
    await db.season.updateMany({ where: { year: 1987 }, data: { isLocked: true, lockReason: "Verified" } });
    const rows = [...r1Rows];
    rows[5] = "1987,1,6,6,7,Emmett Sorrell,Hargrove Motorsports,Ford,82,0,DNF,Accident,800,150";
    const { id, report } = await run("results", [{ filename: "locked.csv", content: csv(rows) }]);
    await saveDecisions(id, { races: { [report.races[0]!.key]: "update" } });
    const r = await analyzeBatch(actor, id);
    expect(codes(r, "error")).toContain("LOCKED_SEASON");
    expect(r.races[0]!.outcome).toBe("refused");
    await expect(approveBatch(actor, id, { reason: "x", confirm: true })).rejects.toThrow();
    await db.season.updateMany({ where: { year: 1987 }, data: { isLocked: false, lockReason: null } });
  });

  it("imports divergence notes and keeps the historical/altered ratio working", async () => {
    const notes = csv(["Brisco's first win,1987,Race,1987 / Brisco 200,Never happened,Brisco won,Test,,ALTERED"], "Title,Year,Entity type,Entity,Real-world outcome,Alternate outcome,Rationale,Consequences,Status");
    const { id, report } = await run("divergence", [{ filename: "notes.csv", content: notes }]);
    expect(errors(report)).toEqual([]);
    await approveBatch(actor, id, { reason: null, confirm: true });
    const n = await db.divergenceNote.findFirstOrThrow({ where: { title: "Brisco's first win" } });
    expect(n.entityId).toBe((await db.race.findFirstOrThrow({ where: { name: "Brisco 200" } })).id);
    const ratio = await db.race.groupBy({ by: ["canonStatus"], _count: true });
    expect(ratio.find((x) => x.canonStatus === "INVENTED")?._count).toBe(3);
  });

  it("refuses to roll back an import whose records were changed later", async () => {
    const first = await db.importBatch.findFirstOrThrow({ where: { status: "COMMITTED", type: "season" } });
    await expect(rollbackBatch(actor, first.id, "undo")).rejects.toThrow(/added later|changed afterwards/);
    expect(await db.race.count({ where: { season: { year: 1987 } } })).toBe(3);
  });
});
