import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { resetDatabase } from "@/test/db-helpers";
import { analyzeBatch, approveBatch, createBatch } from "@/import/service";
import { revertChangeSet } from "@/import/rollback";
import { verifyStats } from "@/stats/db";
import { deleteRace } from "./races";
import { deleteSeason } from "./seasons";

const SEASON = readFileSync("e2e/fixtures/import/test-season-1987.json", "utf8");
let actor: { id: string };
let seasonId: string;
let raceId: string;

/** Everything that makes up the season's results, in a stable order. */
async function results() {
  const orderBy = { id: "asc" } as const;
  return JSON.stringify([
    (await db.race.findMany({ orderBy })).map(({ updatedAt: _u, createdAt: _c, ...r }) => r),
    (await db.raceEntry.findMany({ orderBy })).map(({ updatedAt: _u, createdAt: _c, ...r }: Record<string, unknown>) => r),
    await db.reliefDriver.findMany({ orderBy }),
    await db.caution.findMany({ orderBy, include: { involved: { orderBy: { personId: "asc" } } } }),
    await db.redFlag.findMany({ orderBy }),
    await db.weatherDelay.findMany({ orderBy }),
    await db.leadSegment.findMany({ orderBy }),
    await db.raceDataStatus.findMany({ orderBy: [{ raceId: "asc" }, { category: "asc" }] }),
    (await db.pointsAdjustment.findMany({ orderBy })).map((a) => a.id),
  ]);
}

beforeEach(async () => {
  actor = await resetDatabase();
  const b = await createBatch(actor, { type: "season", files: [{ filename: "s.json", content: SEASON, type: "season" }] });
  await analyzeBatch(actor, b.id);
  await approveBatch(actor, b.id, { reason: null, confirm: true });
  seasonId = (await db.season.findFirstOrThrow({ where: { year: 1987 } })).id;
  const race = await db.race.findFirstOrThrow({ where: { seasonId, resultsState: "PUBLISHED", entries: { some: {} } }, include: { entries: true }, orderBy: { sequence: "asc" } });
  raceId = race.id;
  // The awkward cases: the race points at its own entries, and other records point at the race.
  const [entry, other] = race.entries.filter((e) => e.driverId);
  await db.race.update({ where: { id: raceId }, data: { poleEntryId: entry!.id, fastestLapEntryId: entry!.id } });
  await db.reliefDriver.create({ data: { entryId: entry!.id, personId: other!.driverId! } });
  await db.pointsAdjustment.create({ data: { seasonId, raceId, championship: "DRIVER", personId: entry!.driverId, delta: -5, reason: "Test penalty" } });
  await db.contentDocument.deleteMany({ where: { OR: [{ raceId }, { seasonId }] } });
  for (const [kind, target] of [["RACE_RECAP", { raceId }], ["SEASON_SUMMARY", { seasonId }]] as const) {
    const doc = await db.contentDocument.create({ data: { kind, title: kind, ...target } });
    const rev = await db.contentRevision.create({ data: { documentId: doc.id, body: "Text.", status: "PUBLISHED" } });
    await db.contentDocument.update({ where: { id: doc.id }, data: { publishedRevisionId: rev.id } });
    await db.contentRelation.create({ data: { documentId: doc.id, ...target } });
    await db.timelineEvent.create({ data: { title: kind, year: 1987, category: "OTHER", ...target } as never });
  }
});

describe("deleting a race", () => {
  it("deletes its results with it, recalculates, and keeps the writing unpublished", async () => {
    const races = await db.race.count();
    await deleteRace(actor, raceId);
    expect(await db.race.count()).toBe(races - 1);
    expect(await db.raceEntry.count({ where: { raceId } })).toBe(0);
    expect(await db.raceEntry.count()).toBeGreaterThan(0);
    expect(await db.pointsAdjustment.count({ where: { reason: "Test penalty" } })).toBe(0);
    expect(await db.entryStat.count({ where: { raceId } })).toBe(0);
    expect((await verifyStats(db)).discrepancies).toEqual([]);
    const recap = await db.contentDocument.findFirstOrThrow({ where: { title: "RACE_RECAP" }, include: { revisions: true } });
    expect(recap).toMatchObject({ raceId: null, publishedRevisionId: null, revisions: [{ body: "Text." }] });
    expect(await db.timelineEvent.findFirstOrThrow({ where: { title: "RACE_RECAP" } })).toMatchObject({ raceId: null });
  });

  it("refuses while the season is locked, changing nothing", async () => {
    await db.season.update({ where: { id: seasonId }, data: { isLocked: true, lockReason: "Done" } });
    const before = await results();
    await expect(deleteRace(actor, raceId)).rejects.toThrow(/locked/);
    await expect(deleteSeason(actor, seasonId)).rejects.toThrow(/locked/);
    expect(await results()).toBe(before);
  });
});

describe("deleting a season", () => {
  it("deletes its races and results with it, keeping people, teams, tracks and writing", async () => {
    const kept = async () => [await db.person.count(), await db.team.count(), await db.track.count(), await db.contentDocument.count(), await db.timelineEvent.count()];
    const before = await kept();
    await deleteSeason(actor, seasonId);
    expect(await db.season.count({ where: { id: seasonId } })).toBe(0);
    expect(await db.race.count()).toBe(0);
    expect(await db.raceEntry.count()).toBe(0);
    expect(await db.standingsRow.count()).toBe(0);
    expect(await kept()).toEqual(before);
    expect((await verifyStats(db)).discrepancies).toEqual([]);
  });

  it("records a complete copy in the change history, enough to restore everything", async () => {
    const before = await results();
    await deleteSeason(actor, seasonId);
    const cs = await db.changeSet.findFirstOrThrow({ where: { summary: { startsWith: "Deleted 1987 season" } } });
    await revertChangeSet(actor, cs.id, "Deleted by mistake");
    expect(await results()).toBe(before);
    expect(await db.contentDocument.count({ where: { title: "RACE_RECAP", raceId, publishedRevisionId: { not: null } } })).toBe(1);
  });
});
