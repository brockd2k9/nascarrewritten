import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { resetDatabase } from "@/test/db-helpers";
import { analyzeBatch, approveBatch, createBatch } from "@/import/service";
import { verifyStats } from "@/stats/db";
import type { SimulationReport, SimulationSnapshot } from "@/simulation/run";
import { addRating } from "./sim-config";
import { createRun, decideRun, drainQueue, submitForReview, writeRunArticles, formRunStorylines } from "./simulation";
import { buildSillyInput } from "./silly-season";

/**
 * The Grand National series next to the premier series: an approved Grand
 * National season enters the archive like any other, and the two record books
 * never mix. Fictional 1987 test season.
 */
const SEASON = readFileSync("e2e/fixtures/import/test-season-1987.json", "utf8");
let actor: { id: string };
let cup: string;
let gn: string;
let season: string;
let newcomer: string;
let regular: string;

const book = async (seriesId: string) =>
  JSON.stringify({
    lines: (await db.statLine.findMany({ where: { seriesId }, select: { key: true, starts: true, wins: true, poles: true } })).map((l) => JSON.stringify(l)).sort(),
    records: (await db.recordEntry.findMany({ where: { seriesId }, select: { recordKey: true, trackId: true, subjectId: true, value: true, seasonId: true } })).map((l) => JSON.stringify(l)).sort(),
  });

beforeAll(async () => {
  actor = await resetDatabase();
  const b = await createBatch(actor, { type: "season", files: [{ filename: "s.json", content: SEASON, type: "season" }] });
  await analyzeBatch(actor, b.id);
  await approveBatch(actor, b.id, { reason: null, confirm: true });
  const s87 = await db.season.findFirstOrThrow({ where: { year: 1987 } });
  cup = s87.seriesId;
  const ran = await db.race.findFirstOrThrow({ where: { seasonId: s87.id, resultsState: "PUBLISHED" }, include: { entries: { where: { driverId: { not: null } }, orderBy: { sortOrder: "asc" } } } });
  regular = ran.entries[0]!.driverId!;
  newcomer = (await db.person.create({ data: { slug: "nova-newcomer", firstName: "Nova", lastName: "Newcomer", roles: ["DRIVER"] } })).id;
  gn = (await db.series.create({ data: { slug: "grand-national", name: "Grand National Series", isPremier: false, sortOrder: 10 } })).id;
  season = (await db.season.create({ data: { seriesId: gn, year: 1987, driverPointsSystemId: s87.driverPointsSystemId, ownerPointsSystemId: s87.ownerPointsSystemId } })).id;
  for (let i = 1; i <= 3; i++) {
    const race = await db.race.create({
      data: { seasonId: season, sequence: i, round: i, slug: `gn-${i}`, name: `Feeder ${i}`, trackId: ran.trackId, layoutId: ran.layoutId, scheduledLaps: 100, date: new Date(Date.UTC(1987, 2 + i, 1)), datePrecision: i === 1 ? "DAY" : "MONTH" },
    });
    await db.raceEntry.createMany({ data: [newcomer, ...ran.entries.map((e) => e.driverId!)].map((driverId, n) => ({ raceId: race.id, driverId, teamId: ran.entries[n]?.teamId ?? null, carNumber: String(n + 1), manufacturerId: ran.entries[0]!.manufacturerId, sortOrder: n })) });
  }
  await addRating(actor, "DRIVER", regular, { attribute: "rawSpeed", value: 40, seasonFrom: 1987, seasonTo: null, basis: "ESTIMATED", explanation: "Test", researchId: null });
  await addRating(actor, "DRIVER", regular, { attribute: "rawSpeed", value: 90, seasonFrom: 1987, seasonTo: null, basis: "ESTIMATED", explanation: "Test", researchId: null }, gn);
  await addRating(actor, "DRIVER", newcomer, { attribute: "rawSpeed", value: 95, seasonFrom: 1987, seasonTo: null, basis: "ESTIMATED", explanation: "Test", researchId: null }, gn);
});

describe("the Grand National series", () => {
  it("enters an approved season under its own record book and leaves the Cup book as it was", async () => {
    const cupBook = await book(cup);
    let run;
    // A seed whose small field passes validation.
    for (let i = 0; i < 20; i++) {
      const { id } = await createRun(actor, { type: "SEASON", seasonId: season, participants: null, maxStarters: null, pointsSystemId: null, seed: `GN-${i}`, raceLimit: null, submissionKey: null });
      await drainQueue();
      run = await db.simulationRun.findUniqueOrThrow({ where: { id } });
      if ((run.validation as { ok?: boolean } | null)?.ok !== false) break;
    }
    expect(run!.title).toBe("1987 Grand National season (3 races)");
    // The series' own rating is the one it was run with.
    const speeds = (run!.inputSnapshot as unknown as SimulationSnapshot).races[0]!.cars.filter((c) => c.personId === regular).map((c) => c.driver.rawSpeed?.value);
    expect(speeds).toEqual([90]);

    await submitForReview(actor, run!.id);
    await decideRun(actor, run!.id, "APPROVED", "Test");
    expect(await book(cup)).toBe(cupBook);
    expect((await verifyStats(db)).ok).toBe(true);
    const report = run!.report as unknown as SimulationReport;
    expect(report.races).toHaveLength(3);
    // The newcomer has a career in one book and none in the other.
    expect(await db.entryStat.count({ where: { driverId: newcomer, seriesId: gn } })).toBe(3);
    expect(await db.statLine.count({ where: { subjectId: newcomer, seriesId: cup } })).toBe(0);
    expect(await db.statLine.count({ where: { subjectId: regular, seriesId: gn } })).toBeGreaterThan(0);
    expect(await db.recordEntry.count({ where: { seriesId: gn } })).toBeGreaterThan(0);

    // Approval wrote the articles; writing them again revises the same documents.
    const before = await db.contentDocument.count();
    await writeRunArticles(actor, run!.id);
    await formRunStorylines(actor, run!.id);
    expect(await db.contentDocument.count()).toBe(before);
    const docs = await db.contentDocument.findMany({ where: { OR: [{ seasonId: season }, { race: { seasonId: season } }, { relations: { some: { seasonId: season } } }] }, include: { revisions: true, race: true } });
    expect(docs.length).toBeGreaterThanOrEqual(5);
    const after = await db.simulationRun.findUniqueOrThrow({ where: { id: run!.id } });
    expect(after.articlesNote ?? "").not.toMatch(/contradict|draft/i);
    expect(docs.every((d) => d.publishedRevisionId)).toBe(true);
    const text = docs.flatMap((d) => d.revisions.map((r) => `${d.title}\n${r.body}\n${JSON.stringify(r.sections)}`)).join("\n");
    expect(text).toContain("Grand National");
    expect(text).not.toMatch(/premier[- ]series/i);
    // Only the first race's day is known: no other race's story claims one.
    for (const d of docs.filter((x) => x.race && x.race.datePrecision !== "DAY")) expect(d.inUniverseDate, d.title).toBeNull();
    expect(text).not.toMatch(/May 1, 1987|June 1, 1987/);
    expect((await verifyStats(db)).ok).toBe(true);
  });

  it("feeds the Cup offseason with how its drivers did", async () => {
    const s = await buildSillyInput(db, 1987, "X");
    const me = s.feeder!.drivers.find((d) => d.id === newcomer)!;
    expect(me.form.starts).toBeGreaterThan(0);
    // It is not mistaken for a Cup season.
    expect(s.drivers.some((d) => d.id === newcomer)).toBe(false);
  });

  it("rates a driver who moves up to Cup from the Grand National record", async () => {
    const race = await db.race.findFirstOrThrow({ where: { season: { seriesId: cup }, resultsState: "PUBLISHED" } });
    await db.raceEntry.create({ data: { raceId: race.id, driverId: newcomer, carNumber: "99", sortOrder: 99 } });
    const { id } = await createRun(actor, { type: "RACE", raceId: race.id, year: null, layoutId: null, name: null, round: null, scheduledLaps: null, participants: null, maxStarters: null, pointsSystemId: null, seed: "UP", conditions: { temperatureF: null, precipitation: null, trackCondition: null, visibility: null, wind: null }, referenceSpeedMph: null, submissionKey: null });
    const run = await db.simulationRun.findUniqueOrThrow({ where: { id } });
    const cars = (run.inputSnapshot as unknown as SimulationSnapshot).races[0]!.cars;
    expect(cars.find((c) => c.personId === newcomer)!.driver.rawSpeed).toMatchObject({ value: 61, basis: "ESTIMATED" });
    expect(cars.find((c) => c.personId === regular)!.driver.rawSpeed!.value).toBe(40);
    expect(JSON.stringify(run.inputSnapshot)).toContain("Rated from the Grand National series");
  });
});
