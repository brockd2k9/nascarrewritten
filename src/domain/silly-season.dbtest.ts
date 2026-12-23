import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { resetDatabase } from "@/test/db-helpers";
import { analyzeBatch, approveBatch, createBatch } from "@/import/service";
import { verifyStats } from "@/stats/db";
import { createConsequence, decideConsequence } from "./consequences";
import { lineup, offseasonState, proposeOwnMove, runSillySeason, type OwnMove } from "./silly-season";

const SEASON = readFileSync("e2e/fixtures/import/test-season-1987.json", "utf8");
let actor: { id: string };
let next: string;
let drivers: string[];

/** 1987 has results; 1988 has three scheduled races entered by the same field. */
beforeEach(async () => {
  actor = await resetDatabase();
  const b = await createBatch(actor, { type: "season", files: [{ filename: "s.json", content: SEASON, type: "season" }] });
  await analyzeBatch(actor, b.id);
  await approveBatch(actor, b.id, { reason: null, confirm: true });
  const s87 = await db.season.findFirstOrThrow({ where: { year: 1987 } });
  // Races without results would leave 1987 unfinished.
  await db.race.updateMany({ where: { seasonId: s87.id, resultsState: { not: "PUBLISHED" } }, data: { status: "CANCELLED" } });
  const ran = await db.race.findFirstOrThrow({ where: { seasonId: s87.id, resultsState: "PUBLISHED" }, include: { entries: { where: { driverId: { not: null } } } } });
  const s88 = await db.season.create({ data: { seriesId: s87.seriesId, year: 1988 } });
  next = s88.id;
  for (let i = 1; i <= 3; i++) {
    const race = await db.race.create({ data: { seasonId: next, sequence: i, round: i, slug: `r${i}`, name: `Race ${i}`, trackId: ran.trackId, layoutId: ran.layoutId } });
    await db.raceEntry.createMany({ data: ran.entries.map((e, n) => ({ raceId: race.id, driverId: e.driverId, teamId: e.teamId, carNumber: e.carNumber, manufacturerId: e.manufacturerId, sortOrder: n })) });
  }
  drivers = ran.entries.map((e) => e.driverId!);
});

const own = (over: Partial<OwnMove>): OwnMove => ({ season: 1988, move: "SWAP", driverId: drivers[0]!, otherDriverId: null, teamId: null, carNumber: null, reason: "Test", ...over });
const seats = async () => (await db.raceEntry.findMany({ where: { race: { seasonId: next } }, orderBy: [{ race: { sequence: "asc" } }, { sortOrder: "asc" }], select: { driverId: true, teamId: true, carNumber: true, canonStatus: true } }));

describe("silly season on the archive", () => {
  it("changes nothing until a move is approved, then trades the two drivers' cars in every race", async () => {
    const before = await seats();
    const p = await proposeOwnMove(actor, own({ otherDriverId: drivers[1]! }));
    expect(await seats()).toEqual(before);
    await decideConsequence(actor, p.id, "APPROVE", null);
    const after = await seats();
    const swap = (id: string | null) => (id === drivers[0] ? drivers[1]! : id === drivers[1] ? drivers[0]! : id);
    expect(after.map((e) => e.driverId)).toEqual(before.map((e) => swap(e.driverId)));
    expect(after.map((e) => [e.teamId, e.carNumber])).toEqual(before.map((e) => [e.teamId, e.carNumber]));
    expect(after.filter((e) => e.canonStatus === "ALTERED")).toHaveLength(6);
    expect((await lineup(db, 1988)).filter((c) => c.changed)).toHaveLength(2);
    expect((await verifyStats(db)).ok).toBe(true);
  });
  it("removes, adds and reseats drivers, and refuses a move that matches nothing", async () => {
    const field = drivers.length;
    const out = await proposeOwnMove(actor, own({ move: "SIT_OUT" }));
    await decideConsequence(actor, out.id, "APPROVE", null);
    expect(await seats()).toHaveLength(3 * (field - 1));
    const again = await proposeOwnMove(actor, own({ move: "SIT_OUT" }));
    await expect(decideConsequence(actor, again.id, "APPROVE", null)).rejects.toThrow(/Nothing in the 1988 lineup/);
    const back = await proposeOwnMove(actor, own({ move: "ADD" }));
    await decideConsequence(actor, back.id, "APPROVE", null);
    expect(await seats()).toHaveLength(3 * field);
    const seat = (await seats()).find((e) => e.teamId && e.driverId !== drivers[0])!;
    const take = await proposeOwnMove(actor, own({ move: "SEAT", teamId: seat.teamId, carNumber: seat.carNumber }));
    await decideConsequence(actor, take.id, "APPROVE", null);
    const now = await seats();
    expect(now.filter((e) => e.driverId === drivers[0]).every((e) => e.teamId === seat.teamId)).toBe(true);
    expect(now.filter((e) => e.driverId === drivers[0])).toHaveLength(3);
  });
  it("sets how many races a driver runs, up or down, keeping the ride", async () => {
    const mine = async () => (await seats()).filter((e) => e.driverId === drivers[0]);
    const [ride] = await mine();
    const field = (await seats()).length;
    const less = await proposeOwnMove(actor, own({ move: "RACES", races: 1 }));
    expect(await mine()).toHaveLength(3);
    await decideConsequence(actor, less.id, "APPROVE", null);
    expect(await mine()).toHaveLength(1);
    const more = await proposeOwnMove(actor, own({ move: "RACES", races: 3 }));
    await decideConsequence(actor, more.id, "APPROVE", null);
    expect((await mine()).map((e) => [e.teamId, e.carNumber])).toEqual(Array(3).fill([ride!.teamId, ride!.carNumber]));
    expect(await seats()).toHaveLength(field);
    await expect(proposeOwnMove(actor, own({ move: "RACES", races: 4 }))).rejects.toThrow(/at most 3/);
    await expect(proposeOwnMove(actor, own({ move: "RACES", races: 3 }))).rejects.toThrow(/already entered in 3/);
    await expect(proposeOwnMove(actor, own({ move: "RACES" }))).rejects.toThrow(/how many races/);
    // A driver with no entries that season comes back with last season's ride.
    await db.raceEntry.deleteMany({ where: { race: { seasonId: next }, driverId: drivers[0]! } });
    const back = await proposeOwnMove(actor, own({ move: "RACES", races: 2 }));
    await decideConsequence(actor, back.id, "APPROVE", null);
    expect((await mine()).map((e) => e.teamId)).toEqual([ride!.teamId, ride!.teamId]);
  });
  it("never touches a race that has results, or a locked season", async () => {
    const first = await db.race.findFirstOrThrow({ where: { seasonId: next, sequence: 1 }, include: { entries: { orderBy: { sortOrder: "asc" } } } });
    await db.raceEntry.update({ where: { id: first.entries[0]!.id }, data: { finishPosition: 1 } });
    const p = await proposeOwnMove(actor, own({ otherDriverId: drivers[1]! }));
    await decideConsequence(actor, p.id, "APPROVE", null);
    expect((await db.raceEntry.findUniqueOrThrow({ where: { id: first.entries[0]!.id } })).driverId).toBe(drivers[0]);
    const q = await proposeOwnMove(actor, own({ otherDriverId: drivers[1]! }));
    await db.season.update({ where: { id: next }, data: { isLocked: true, lockReason: "Test" } });
    const before = await seats();
    await expect(decideConsequence(actor, q.id, "APPROVE", null)).rejects.toThrow(/locked/);
    expect(await seats()).toEqual(before);
  });
  it("suggests from the results, replacing only suggestions nobody acted on", async () => {
    expect((await offseasonState(db, 1987)).ready).toBeNull();
    // A driver with a strong 1987 who is missing from 1988 has a reason to race on.
    await db.raceEntry.deleteMany({ where: { race: { seasonId: next }, driverId: drivers[0]! } });
    const mine = await proposeOwnMove(actor, own({ driverId: drivers[1]!, otherDriverId: drivers[2]! }));
    const n = await runSillySeason(actor, 1987, "X");
    const list = () => db.consequenceProposal.findMany({ where: { seasonYear: 1988 }, orderBy: { title: "asc" }, select: { id: true, title: true, personId: true } });
    const one = await list();
    expect(one).toHaveLength(n + 1);
    expect(await runSillySeason(actor, 1987, "X")).toBe(n);
    const two = await list();
    expect(two.map((p) => p.title)).toEqual(one.map((p) => p.title));
    expect(two.some((p) => p.id === mine.id)).toBe(true);
    expect(two.filter((p) => p.personId === drivers[1])).toHaveLength(1);
  });
  it("will not run before the season is finished", async () => {
    await expect(runSillySeason(actor, 1988, null)).rejects.toThrow(/not finished/);
  });
});

describe("an approved rating change over estimated ratings", () => {
  const change = (seasonFrom: number, value: number) =>
    createConsequence(actor, {
      kind: "RATING_CHANGE", title: "Confidence from the title", whatHappened: "Won the title", rationale: "Test", immediateEffects: null, futureEffects: null, editorialNotes: null,
      affectedYears: [seasonFrom], personId: drivers[0]!, person2Id: null, payload: { subjectType: "DRIVER", subjectId: drivers[0]!, attribute: "rawSpeed", value, seasonFrom },
    });
  const periods = async () => (await db.simRating.findMany({ orderBy: { seasonFrom: "asc" } })).map((r) => [r.seasonFrom, r.seasonTo, r.value, r.basis]);

  it("lasts until the next rating on file, replacing only an estimate for the same season", async () => {
    const base = { subjectType: "DRIVER" as const, subjectId: drivers[0]!, personId: drivers[0]!, attribute: "rawSpeed", basis: "ESTIMATED" as const, explanation: "Test" };
    await db.simRating.createMany({ data: [{ ...base, value: 50, seasonFrom: 1985, seasonTo: 1989 }, { ...base, value: 52, seasonFrom: 1990 }] });
    await decideConsequence(actor, (await change(1988, 60)).id, "APPROVE", null);
    expect(await periods()).toEqual([[1985, 1987, 50, "ESTIMATED"], [1988, 1989, 60, "ALTERNATE_HISTORY"], [1990, null, 52, "ESTIMATED"]]);
    await decideConsequence(actor, (await change(1990, 61)).id, "APPROVE", null);
    expect((await periods()).at(-1)).toEqual([1990, null, 61, "ALTERNATE_HISTORY"]);
    await expect(decideConsequence(actor, (await change(1988, 70)).id, "APPROVE", null)).rejects.toThrow(/edit that rating instead/);
  });
});
