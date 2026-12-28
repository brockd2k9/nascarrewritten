import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { resetDatabase } from "@/test/db-helpers";
import { analyzeBatch, approveBatch, createBatch } from "@/import/service";
import { rebuildStats } from "@/stats/db";
import { setPlanStandings, saveSeasonPlan } from "@/domain/canon";
import { createDocument, publishRevision, saveDraft } from "@/domain/content";
import { deleteArticlesInYears, restoreArticleBatch, surveyArticles } from "@/domain/article-cleanup";
import { approveHistoricalImport, previewHistoricalImport, rejectHistoricalImport } from "@/historical/service";
import { compareRows, seasonFinishes } from "@/lib/queries/compare";
import { bySeries } from "@/stats/compare";
import { GRAND_NATIONAL_SLUG } from "@/lib/series";
import { buildSillyInput } from "@/domain/silly-season";

/**
 * The 1987–1991 expansion against a real database: a second series beside the
 * premier one, separate championship plans, comparisons, the real-life
 * reference import and the article cleanup with backup and restore.
 */
const SEASON = readFileSync("e2e/fixtures/import/test-season-1987.json", "utf8");
let actor: { id: string };
let cupId: string;
let gnId: string;
let alton: string;
let dewey: string;
const u = { currentYear: 1992, currentDate: new Date(Date.UTC(1992, 1, 1)) } as never;
const rebuild = () => db.$transaction((tx) => rebuildStats(tx, "test"), { timeout: 120_000 });
const cupRows = () => db.statLine.findMany({ where: { seriesId: cupId }, orderBy: { key: "asc" } });

beforeAll(async () => {
  actor = await resetDatabase();
  const b = await createBatch(actor, { type: "season", files: [{ filename: "s.json", content: SEASON, type: "season" }] });
  await analyzeBatch(actor, b.id);
  await approveBatch(actor, b.id, { reason: null, confirm: true });
  cupId = (await db.series.findFirstOrThrow({ where: { isPremier: true } })).id;
  alton = (await db.person.findFirstOrThrow({ where: { firstName: "Alton" } })).id;
  dewey = (await db.person.findFirstOrThrow({ where: { firstName: "Dewey" } })).id;
}, 120_000);

describe("a second series", () => {
  it("adds Grand National results without changing a single Cup statistic", async () => {
    await rebuild();
    const before = JSON.stringify(await cupRows());
    const cupRecords = JSON.stringify(await db.recordEntry.findMany({ where: { seriesId: cupId }, orderBy: [{ recordKey: "asc" }, { trackId: "asc" }, { layoutId: "asc" }, { period: "asc" }, { rank: "asc" }, { subjectId: "asc" }, { raceId: "asc" }], select: { recordKey: true, trackId: true, period: true, subjectId: true, value: true, rank: true } }));
    gnId = (await db.series.create({ data: { slug: GRAND_NATIONAL_SLUG, name: "NASCAR Grand National Series", shortName: "Grand National", sortOrder: 1 } })).id;
    const cupSeason = await db.season.findFirstOrThrow({ where: { seriesId: cupId, year: 1987 } });
    const gnSeason = await db.season.create({ data: { seriesId: gnId, year: 1987, driverPointsSystemId: cupSeason.driverPointsSystemId, ownerPointsSystemId: cupSeason.ownerPointsSystemId, status: "COMPLETE" } });
    // A Grand National race the Saturday before the first Cup race, at its track: same weekend, separate race.
    const cupRace = await db.race.findFirstOrThrow({ where: { seasonId: cupSeason.id }, orderBy: { sequence: "asc" }, include: { entries: true } });
    const { id: _id, slug: _slug, seasonId: _s, entries, weekendId: _w, createdAt: _c, updatedAt: _u, ...race } = cupRace;
    const weekend = await db.raceWeekend.create({ data: { slug: "test-weekend", trackId: cupRace.trackId, startDate: new Date(cupRace.date!.getTime() - 86_400_000) } });
    const gnRace = await db.race.create({ data: { ...race, fastestLapEntryId: null, seasonId: gnSeason.id, slug: "gn-race", name: "GN 200", date: new Date(cupRace.date!.getTime() - 86_400_000), weekendId: weekend.id } });
    await db.race.update({ where: { id: cupRace.id }, data: { weekendId: weekend.id } });
    // Reverse the finishing order so the Grand National leader board differs from Cup's.
    const n = entries.length;
    await db.raceEntry.createMany({ data: entries.map(({ id: _e, raceId: _r, createdAt: _a, updatedAt: _b, ...e }) => ({ ...e, raceId: gnRace.id, finishPosition: e.finishPosition ? n + 1 - e.finishPosition : null, prizeMoney: null })) as never });
    await rebuild();

    expect(JSON.stringify(await cupRows())).toBe(before);
    expect(JSON.stringify(await db.recordEntry.findMany({ where: { seriesId: cupId }, orderBy: [{ recordKey: "asc" }, { trackId: "asc" }, { layoutId: "asc" }, { period: "asc" }, { rank: "asc" }, { subjectId: "asc" }, { raceId: "asc" }], select: { recordKey: true, trackId: true, period: true, subjectId: true, value: true, rank: true } }))).toBe(cupRecords);
    const gnCareer = await db.statLine.findMany({ where: { seriesId: gnId, scope: "CAREER", subjectType: "DRIVER" } });
    expect(gnCareer.length).toBeGreaterThan(0);
    expect(gnCareer.every((l) => l.key.startsWith(`${gnId}|`))).toBe(true);
    expect(await db.recordEntry.count({ where: { seriesId: gnId } })).toBeGreaterThan(0);
    const cupStandings = await db.standingsRow.findMany({ where: { seasonId: cupSeason.id, championship: "DRIVER" } });
    const gnStandings = await db.standingsRow.findMany({ where: { seasonId: gnSeason.id, championship: "DRIVER" } });
    expect(gnStandings.length).toBeGreaterThan(0);
    expect(cupStandings.length).toBeGreaterThan(0);
  }, 120_000);

  it("weighs Grand National seasons for Cup opportunities without mixing them into Cup form", async () => {
    const input = await buildSillyInput(db, 1987, "test-seed");
    const gnSeason = await db.season.findFirstOrThrow({ where: { seriesId: gnId, year: 1987 } });
    const champion = await db.standingsRow.findFirstOrThrow({ where: { seasonId: gnSeason.id, championship: "DRIVER", isFinal: true, position: 1 } });
    const prospect = input.prospects!.find((p) => p.id === champion.driverId);
    expect(prospect).toMatchObject({ position: 1, races: 1, series: "Grand National" });
    expect(prospect!.form.starts).toBe(1);
    // The same driver's Cup form counts only Cup races.
    const cupStarts = await db.raceEntry.count({ where: { driverId: champion.driverId, finishPosition: { not: null }, race: { season: { seriesId: cupId, year: 1987 }, countsForPoints: true, resultsState: "PUBLISHED" } } });
    expect(input.drivers.find((d) => d.id === champion.driverId)?.universe.starts ?? 0).toBe(cupStarts);
  }, 60_000);

  it("compares drivers per series, never combined; a shared weekend is not a shared race", async () => {
    const series = await db.series.findMany({ orderBy: { sortOrder: "asc" } });
    const rows = await compareRows(u, alton, series as never);
    const m = bySeries(rows, await seasonFinishes(u, alton), { seriesIds: [cupId, gnId], from: null, to: null });
    const cupLine = await db.statLine.findFirstOrThrow({ where: { seriesId: cupId, scope: "CAREER", subjectType: "DRIVER", subjectId: alton } });
    const gnLine = await db.statLine.findFirstOrThrow({ where: { seriesId: gnId, scope: "CAREER", subjectType: "DRIVER", subjectId: alton } });
    expect(m.get(cupId)!.starts).toBe(cupLine.starts);
    expect(m.get(cupId)!.wins).toBe(cupLine.wins);
    expect(m.get(gnId)!.starts).toBe(gnLine.starts);
    expect(m.get(gnId)!.wins).toBe(gnLine.wins);
    expect(new Set(rows.filter((r) => r.seriesId === gnId).map((r) => r.raceId)).size).toBe(1);
  });
});

describe("separate championship plans", () => {
  it("keeps the Grand National plan apart from the Cup plan", async () => {
    await saveSeasonPlan(actor, 1988, { plannedRaceCount: 30, pointsSystemId: null, summary: null, notes: null });
    await setPlanStandings(actor, 1988, [{ position: 1, personId: alton }, { position: 2, personId: dewey }], gnId);
    await setPlanStandings(actor, 1988, [{ position: 1, personId: dewey }]);
    const rows = await db.seasonPlanStanding.findMany({ where: { plan: { year: 1988 } }, orderBy: [{ seriesId: "asc" }, { position: "asc" }] });
    expect(rows.filter((r) => r.seriesId === gnId).map((r) => r.personId)).toEqual([alton, dewey]);
    expect(rows.filter((r) => r.seriesId === null).map((r) => r.personId)).toEqual([dewey]);
    // Re-setting Cup leaves Grand National alone, and the premier rows stay unique.
    await setPlanStandings(actor, 1988, [{ position: 1, personId: alton }]);
    expect(await db.seasonPlanStanding.count({ where: { plan: { year: 1988 }, seriesId: gnId } })).toBe(2);
    await expect(db.seasonPlanStanding.create({ data: { planId: rows[0]!.planId, position: 1, personId: dewey } })).rejects.toThrow();
  });
});

describe("real-life reference import", () => {
  const CSV = [
    "driver,series,year,starts,wins,top5,top10,laps_led,source_title,source_url,confidence,last_verified",
    "Alton Brisco,cup,1987,3,1,2,3,,Test almanac,https://example.org/a,VERIFIED,2026-12-20",
    "Nobody Known,cup,1987,3,1,2,3,,Test almanac,,SINGLE_SOURCE,2026-12-20",
    "Alton Brisco,gn,1987,30,40,2,3,,Bad row,,VERIFIED,2026-12-20",
  ].join("\n");

  it("previews, matches and validates without touching results; approval is audited", async () => {
    const results = await db.raceEntry.count();
    const stats = await db.statLine.count();
    const imp = await previewHistoricalImport(actor, "test.csv", CSV);
    const lines = await db.historicalStatLine.findMany({ where: { importId: imp.id }, orderBy: { driverName: "asc" } });
    expect(lines).toHaveLength(2);
    expect(lines.every((l) => l.status === "PENDING")).toBe(true);
    expect(lines.find((l) => l.driverName === "Alton Brisco")!.personId).toBe(alton);
    expect(lines.find((l) => l.driverName === "Nobody Known")!.personId).toBeNull();
    expect(lines[0]!.lapsLed).toBeNull();
    await approveHistoricalImport(actor, imp.id);
    expect(await db.historicalStatLine.count({ where: { importId: imp.id, status: "APPROVED" } })).toBe(2);
    await expect(approveHistoricalImport(actor, imp.id)).rejects.toThrow(/already/);
    expect(await db.raceEntry.count()).toBe(results);
    expect(await db.statLine.count()).toBe(stats);
    expect(await db.changeSet.count({ where: { summary: { contains: "real-life reference import" } } })).toBe(2);
    const other = await previewHistoricalImport(actor, "again.csv", CSV.replace("Test almanac", "Other almanac"));
    await rejectHistoricalImport(actor, other.id);
    expect(await db.historicalStatLine.count({ where: { importId: other.id, status: "REJECTED" } })).toBe(2);
  });
});

describe("article cleanup", () => {
  it("backs up and deletes only the span's articles, keeps everything else, and restores", async () => {
    const mk = async (title: string, date: string | null) => createDocument(actor, { kind: "ARTICLE", title, slug: null, inUniverseDate: date, targetId: null });
    const a88 = await mk("Spring at Darlington", "1988-04-10");
    const a91 = await mk("Season Finale", "1991-11-17");
    const a86 = await mk("1986 in Review", "1986-12-01");
    const a92 = await mk("Looking Ahead", "1992-01-15");
    const undated = await mk("Undated Feature", null);
    await saveDraft(actor, a88.id, { body: "Text.", summary: null });
    const rev = await db.contentRevision.findFirstOrThrow({ where: { documentId: a88.id } });
    await publishRevision(actor, rev.id, { confirmAiReview: false });
    const bio = await db.contentDocument.count({ where: { kind: { not: "ARTICLE" } } });

    const before = await surveyArticles(db, 1987, 1991);
    expect(before.toDelete.map((a) => a.title).sort()).toEqual(["Season Finale", "Spring at Darlington"]);
    expect(before.ambiguous.map((a) => a.title)).toEqual(["Undated Feature"]);

    const r = await deleteArticlesInYears(actor, 1987, 1991);
    expect(r.deleted).toHaveLength(2);
    expect((await surveyArticles(db, 1987, 1991)).toDelete).toHaveLength(0);
    for (const id of [a86.id, a92.id, undated.id]) expect(await db.contentDocument.findUnique({ where: { id } })).not.toBeNull();
    expect(await db.contentDocument.count({ where: { kind: { not: "ARTICLE" } } })).toBe(bio);
    expect(await db.contentBackup.count({ where: { batch: r.batch } })).toBe(2);
    expect(await db.changeSet.findFirst({ where: { summary: "Deleted the 1987–1991 articles (backed up)" } })).not.toBeNull();

    await restoreArticleBatch(actor, r.batch);
    const back = await db.contentDocument.findUniqueOrThrow({ where: { id: a88.id }, include: { revisions: true } });
    expect(back.publishedRevisionId).toBe(rev.id);
    expect(back.revisions.length).toBeGreaterThan(0);
    expect(await db.contentDocument.findUnique({ where: { id: a91.id } })).not.toBeNull();
    await expect(restoreArticleBatch(actor, r.batch)).rejects.toThrow(/Nothing to restore/);
  });
});
