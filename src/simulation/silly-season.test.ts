import { describe, expect, it } from "vitest";
import { finishScore, formOf, proposeSillySeason, type SillyDriver, type SillyInput, type SillyTeam } from "./silly-season";

const form = (starts: number, wins: number, avg: number) => ({ starts, wins, score: starts * avg });
const ride = (teamId: string, carNumber: string, races = 20) => ({ teamId, carNumber, manufacturerId: null, races });
const driver = (id: string, over: Partial<SillyDriver>): SillyDriver => ({ id, name: `Driver ${id.toUpperCase()}x`, universe: form(20, 0, 45), real: form(20, 0, 45), ride: null, next: null, nextRaces: 20, ...over });
const team = (id: string, over: Partial<SillyTeam> = {}): SillyTeam => ({ id, name: `Team ${id}`, ownerIds: [], universe: form(20, 0, 45), real: form(20, 0, 45), nextCars: [{ carNumber: "1", races: 20 }], ...over });
const input = (over: Partial<SillyInput>): SillyInput => ({ year: 1955, seed: "S", races: 20, drivers: [], teams: [], changedDriverIds: [], settledIds: [], ...over });

// A rises far above reality with a weak team; B falls short with a strong one.
const rise = () =>
  input({
    drivers: [
      driver("a", { universe: form(20, 6, 85), real: form(20, 0, 40), ride: ride("weak", "7"), next: ride("weak", "7") }),
      driver("b", { universe: form(20, 0, 40), real: form(20, 5, 75), ride: ride("strong", "1"), next: ride("strong", "1") }),
    ],
    teams: [team("weak"), team("strong", { universe: form(20, 4, 75) })],
  });

describe("silly season", () => {
  it("scores finishes from last to a win and shrinks small samples", () => {
    expect([finishScore(1, 30), finishScore(30, 30), finishScore(1, 1)]).toEqual([100, 0, 100]);
    expect(formOf({ starts: 0, wins: 0, score: 0 })).toBe(45);
    expect(formOf(form(1, 1, 100))).toBeLessThan(60);
  });
  it("suggests nothing when the universe matches reality", () => {
    expect(proposeSillySeason(input({ drivers: [driver("a", { next: ride("t", "1") }), driver("b", { next: ride("u", "2") })], teams: [team("t"), team("u")] }))).toEqual([]);
  });
  it("moves a driver who beat reality into the seat of one who fell short, the same way for the same seed", () => {
    const p = proposeSillySeason(rise());
    expect(p.map((x) => x.change)).toEqual([{ lineup: "SWAP", season: 1956, driverId: "a", otherDriverId: "b" }]);
    expect(proposeSillySeason(rise())).toEqual(p);
  });
  it("never takes a car from a driver who owns it, or suggests anyone already decided", () => {
    const owned = rise();
    owned.teams[1]!.ownerIds = ["b"];
    expect(proposeSillySeason(owned)).toEqual([]);
    expect(proposeSillySeason({ ...rise(), settledIds: ["b"] })).toEqual([]);
  });
  it("lets a driver whose real career ends race on, in the same car or with the team added back", () => {
    const gone = driver("a", { universe: form(20, 5, 80), real: form(20, 0, 50), ride: ride("t", "7"), nextRaces: 0 });
    expect(proposeSillySeason(input({ drivers: [gone], teams: [team("t", { nextCars: [] })] }))[0]!.change).toEqual({ lineup: "ADD", season: 1956, driverId: "a", teamId: "t", carNumber: "7", manufacturerId: null, races: 20 });
    const heir = driver("h", { next: ride("t", "7") });
    expect(proposeSillySeason(input({ drivers: [gone, heir], teams: [team("t")] }))[0]!.change).toEqual({ lineup: "SEAT", season: 1956, driverId: "a", teamId: "t", carNumber: "7" });
    // An ordinary season gives no reason to overrule history.
    expect(proposeSillySeason(input({ drivers: [{ ...gone, universe: form(20, 0, 50) }], teams: [team("t")] }))).toEqual([]);
  });
  it("asks whether an approved ride continues", () => {
    const i = input({
      drivers: [driver("a", { ride: ride("new", "1"), next: ride("old", "9") }), driver("b", { ride: ride("old", "9"), next: ride("new", "1") })],
      teams: [team("new"), team("old")],
      changedDriverIds: ["a", "b"],
    });
    expect(proposeSillySeason(i).map((p) => p.change)).toEqual([{ lineup: "SWAP", season: 1956, driverId: "a", otherDriverId: "b" }]);
  });
  it("can cut the weakest car of a team that collapsed", () => {
    const i = input({ teams: [team("t", { universe: form(40, 0, 15), real: form(40, 8, 70), nextCars: [{ carNumber: "1", races: 20 }, { carNumber: "2", races: 9 }] })] });
    const found = ["1", "2", "3", "4", "5", "6"].flatMap((seed) => proposeSillySeason({ ...i, seed }));
    expect(found.length).toBeGreaterThan(0);
    expect(found[0]!.change).toEqual({ lineup: "WITHDRAW_TEAM", season: 1956, teamId: "t", carNumber: "2" });
  });
});

describe("retirements", () => {
  const ride = { teamId: "t1", carNumber: "9", manufacturerId: null, races: 20 };
  it("are proposed for older drivers still in the real lineup, as a proposal to retire from every later season", () => {
    const old = Array.from({ length: 30 }, (_, i) => driver(`o${i}`, { age: 52, seasons: 15, universe: form(20, 0, 500), ride, next: ride }));
    const young = Array.from({ length: 30 }, (_, i) => driver(`y${i}`, { age: 28, seasons: 3, universe: form(20, 0, 500), ride, next: ride }));
    const out = proposeSillySeason(input({ drivers: [...old, ...young], seed: "RET" })).filter((p) => p.change.lineup === "RETIRE");
    expect(out.length).toBeGreaterThan(0);
    expect(out.length).toBeLessThanOrEqual(6);
    for (const p of out) {
      expect(p.kind).toBe("DRIVER_RETIREMENT");
      expect(p.personId).toMatch(/^o/);
      expect(p.change).toEqual({ lineup: "RETIRE", season: 1956, driverId: p.personId });
      expect(p.title).toMatch(/retires after the 1955 season$/);
      expect(p.whatHappened).toContain("was 52 at the end of 1955");
    }
    // Not for a driver the real lineup already leaves out.
    expect(proposeSillySeason(input({ drivers: old.map((d) => ({ ...d, next: null, nextRaces: 0 })), seed: "RET" })).filter((p) => p.change.lineup === "RETIRE")).toEqual([]);
  });
});
