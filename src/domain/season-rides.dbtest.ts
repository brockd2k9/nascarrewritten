import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { resetDatabase } from "@/test/db-helpers";
import { analyzeBatch, approveBatch, createBatch } from "@/import/service";
import { verifyStats } from "@/stats/db";
import { changeSeasonRide, rideKey, seasonRides, type SeasonRideChange } from "./season-rides";

const SEASON = readFileSync("e2e/fixtures/import/test-season-1987.json", "utf8");
let actor: { id: string };
let seasonId: string;

beforeEach(async () => {
  actor = await resetDatabase();
  const b = await createBatch(actor, { type: "season", files: [{ filename: "s.json", content: SEASON, type: "season" }] });
  await analyzeBatch(actor, b.id);
  await approveBatch(actor, b.id, { reason: null, confirm: true });
  seasonId = (await db.season.findFirstOrThrow({ where: { year: 1987 } })).id;
});

const change = (over: Partial<SeasonRideChange>): SeasonRideChange => ({ races: "ALL", carNumber: null, teamId: null, manufacturerId: null, onTaken: "STOP", ...over });
const entries = (driverId: string) => db.raceEntry.findMany({ where: { driverId, race: { seasonId } }, orderBy: { race: { sequence: "asc" } } });

describe("changing a driver's number and team for a season", () => {
  it("changes every race, keeps the results and recalculates the statistics", async () => {
    const [d] = await seasonRides(seasonId);
    const before = await entries(d!.id);
    const team = await db.team.create({ data: { slug: "new-team", name: "New Team" } });
    await expect(changeSeasonRide(actor, seasonId, d!.id, change({ carNumber: "943" }), null)).rejects.toThrow(/Give a reason/);
    await changeSeasonRide(actor, seasonId, d!.id, change({ carNumber: "943", teamId: team.id }), "I want it this way");
    const after = await entries(d!.id);
    expect(after.length).toBeGreaterThan(1);
    expect(after.every((e) => e.carNumber === "943" && e.teamId === team.id)).toBe(true);
    expect(after.map((e) => [e.finishPosition, e.lapsCompleted, e.lapsLed])).toEqual(before.map((e) => [e.finishPosition, e.lapsCompleted, e.lapsLed]));
    expect((await db.statLine.findFirstOrThrow({ where: { subjectType: "TEAM", subjectId: team.id, scope: "CAREER" } })).entries).toBeGreaterThan(0);
    expect((await verifyStats(db)).ok).toBe(true);
    await expect(changeSeasonRide(actor, seasonId, d!.id, change({ carNumber: "943" }), "Again")).rejects.toThrow(/already has that number/);
  });

  it("refuses a number another driver has, or trades with them", async () => {
    const race = await db.race.findFirstOrThrow({ where: { seasonId, resultsState: "PUBLISHED" }, include: { entries: { where: { driverId: { not: null }, carNumber: { not: null } } } } });
    const [a, b] = race.entries;
    await expect(changeSeasonRide(actor, seasonId, a!.driverId!, change({ carNumber: b!.carNumber }), "x")).rejects.toThrow(/is already used by/);
    expect((await db.raceEntry.findUniqueOrThrow({ where: { id: a!.id } })).carNumber).toBe(a!.carNumber);
    await changeSeasonRide(actor, seasonId, a!.driverId!, change({ carNumber: b!.carNumber, onTaken: "SWAP" }), "x");
    expect((await db.raceEntry.findUniqueOrThrow({ where: { id: a!.id } })).carNumber).toBe(b!.carNumber);
    expect((await db.raceEntry.findUniqueOrThrow({ where: { id: b!.id } })).carNumber).toBe(a!.carNumber);
    expect((await verifyStats(db)).ok).toBe(true);
  });

  it("can change only one of the driver's rides, and never a locked season", async () => {
    const d = (await seasonRides(seasonId)).find((x) => x.entries.length > 1)!;
    const [first, ...rest] = await entries(d.id);
    await db.raceEntry.update({ where: { id: first!.id }, data: { carNumber: "901" } });
    await changeSeasonRide(actor, seasonId, d.id, change({ races: rideKey({ ...first!, carNumber: "901" }), carNumber: "902" }), "x");
    const after = await entries(d.id);
    expect(after[0]!.carNumber).toBe("902");
    expect(after.slice(1).map((e) => e.carNumber)).toEqual(rest.map((e) => e.carNumber));
    await db.season.update({ where: { id: seasonId }, data: { isLocked: true, lockReason: "done" } });
    await expect(changeSeasonRide(actor, seasonId, d.id, change({ carNumber: "903" }), "x")).rejects.toThrow(/locked/);
  });
});
