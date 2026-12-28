import { describe, expect, it } from "vitest";
import { SPONSOR_GAIN, SPONSOR_LOSS, sponsorEquipmentDelta } from "./sponsors";
import { enterChance, factoryDeltas, factoryState, withdrawChance } from "./factories";
import { makeLimitDeltas, parityWeight, scheduleDate } from "./rules";
import { chiefPreparationDelta, chiefRating } from "./crew-chiefs";
import { finishScore, formOf, PROMOTION_RACES, promotionChance, promotionStrength, proposeSillySeason, sponsorLeaveChance, type SillyProspect, teamChangeChance, type SillyDriver, type SillyInput, type SillyMake, type SillyTeam, type SillyChief } from "./silly-season";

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

describe("team sales and closures", () => {
  const car = { teamId: "t1", carNumber: "7", manufacturerId: null, races: 20 };
  const owner = (over: Partial<{ id: string; name: string; age: number | null; dead: boolean }> = {}) => ({ id: "own1", name: "Owner Onex", age: 50, dead: false, ...over });
  it("a team whose owner died is sold to its driver in form, or closes when nobody can buy it", () => {
    const t1 = team("t1", { name: "Team One", owners: [owner({ dead: true })], ownerIds: ["own1"] });
    const star = driver("d1", { ride: car, next: car, universe: form(20, 3, 70) });
    const sold = Array.from({ length: 12 }, (_, i) => proposeSillySeason(input({ teams: [t1], drivers: [star], seed: `OWN${i}` })).find((p) => p.teamId === "t1"));
    const sales = sold.filter((p) => p?.change.lineup === "SELL");
    expect(sales.length).toBeGreaterThan(0);
    for (const p of sales) {
      expect(p!.kind).toBe("TEAM_SALE");
      expect(p!.change).toEqual({ lineup: "SELL", season: 1956, teamId: "t1", buyerId: "d1" });
      expect(p!.title).toBe("Driver D1x buys Team One for 1956");
      expect(p!.whatHappened).toMatch(/^Owner Onex died during 1955\./);
    }
    // No driver in form and no successful owner: it closes.
    const weak = driver("d1", { ride: car, next: car, universe: form(20, 0, 30) });
    const closes = Array.from({ length: 12 }, (_, i) => proposeSillySeason(input({ teams: [t1], drivers: [weak], seed: `OWN${i}` })).find((p) => p.teamId === "t1")).filter(Boolean);
    expect(closes.length).toBeGreaterThan(0);
    for (const p of closes) {
      expect(p!.kind).toBe("TEAM_CLOSURE");
      expect(p!.change).toEqual({ lineup: "CLOSE", season: 1956, teamId: "t1" });
      expect(p!.immediateEffects).toContain("Without a ride: Driver D1x");
    }
  });

  it("buyers are only real people in the sport: never invented, never the dead", () => {
    const t1 = team("t1", { owners: [owner({ dead: true })], ownerIds: ["own1"], universe: form(20, 0, 20) });
    const t2 = team("t2", { owners: [owner({ id: "own2", name: "Rich Ownerx" })], ownerIds: ["own2"], universe: form(20, 5, 80) });
    const t3 = team("t3", { owners: [owner({ id: "own3", name: "Gone Ownerx", dead: true })], ownerIds: ["own3"], universe: form(20, 5, 80), nextCars: [] });
    for (let i = 0; i < 15; i++) {
      for (const p of proposeSillySeason(input({ teams: [t1, t2, t3], seed: `B${i}` })).filter((x) => x.change.lineup === "SELL")) {
        expect(["own2"]).toContain((p.change as { buyerId: string }).buyerId);
      }
    }
  });

  it("odds: an owner's death almost always; a struggling team or an old owner sometimes; otherwise never", () => {
    expect(teamChangeChance({ ownerDead: true, ownerAge: 40, form: 70, starts: 20, regular: 5 })).toBe(0.9);
    expect(teamChangeChance({ ownerDead: false, ownerAge: 45, form: 50, starts: 20, regular: 5 })).toBe(0);
    expect(teamChangeChance({ ownerDead: false, ownerAge: 45, form: 20, starts: 20, regular: 5 })).toBeGreaterThan(teamChangeChance({ ownerDead: false, ownerAge: 45, form: 30, starts: 20, regular: 5 }));
    expect(teamChangeChance({ ownerDead: false, ownerAge: 45, form: 20, starts: 2, regular: 5 })).toBe(0);
    expect(teamChangeChance({ ownerDead: false, ownerAge: 78, form: 50, starts: 20, regular: 5 })).toBeGreaterThan(teamChangeChance({ ownerDead: false, ownerAge: 66, form: 50, starts: 20, regular: 5 }));
    expect(teamChangeChance({ ownerDead: false, ownerAge: 80, form: 10, starts: 20, regular: 5 })).toBeLessThanOrEqual(0.6);
  });
});

describe("sponsors", () => {
  const sponsor = (id: string, over: Partial<{ firstYear: number; lastYear: number | null }> = {}) => ({ id, name: `Sponsor ${id}`, firstYear: 1950, lastYear: null, ...over });
  const all = (i: SillyInput, n = 20) => Array.from({ length: n }, (_, k) => proposeSillySeason({ ...i, seed: `SP${k}` })).flat().filter((p) => p.kind === "SPONSORSHIP");

  it("an approved sponsor from the register joins a team that did well; never one not yet in racing", () => {
    const strong = team("t1", { name: "Strong Team", universe: form(20, 6, 80) });
    const joins = all(input({ teams: [strong], sponsors: [sponsor("s1"), sponsor("late", { firstYear: 1960 }), sponsor("gone", { lastYear: 1954 })] }));
    expect(joins.length).toBeGreaterThan(0);
    for (const p of joins) {
      expect(p.change).toEqual({ lineup: "SPONSOR_JOIN", season: 1956, teamId: "t1", sponsorId: "s1" });
      expect(p.title).toBe("Sponsor s1 sponsors Strong Team from 1956");
    }
    // A weak team, or one that already has a sponsor, gets none.
    expect(all(input({ teams: [team("t2", { universe: form(20, 0, 40) })], sponsors: [sponsor("s1")] }))).toEqual([]);
    expect(all(input({ teams: [team("t3", { universe: form(20, 6, 80), sponsors: [{ id: "s9", name: "Sponsor s9", since: 1954, lastYear: null }] })], sponsors: [sponsor("s1")] }))).toEqual([]);
    // No sponsors in the register: nothing is invented.
    expect(all(input({ teams: [strong] }))).toEqual([]);
  });

  it("a sponsor leaves a struggling team, or when its years end", () => {
    const weak = team("t1", { name: "Weak Team", universe: form(20, 0, 20), sponsors: [{ id: "s1", name: "Sponsor s1", since: 1953, lastYear: null }] });
    const leaves = all(input({ teams: [weak] }));
    expect(leaves.length).toBeGreaterThan(0);
    for (const p of leaves) expect(p.change).toEqual({ lineup: "SPONSOR_LEAVE", season: 1956, teamId: "t1", sponsorId: "s1" });
    const ends = team("t2", { universe: form(20, 3, 70), sponsors: [{ id: "s2", name: "Sponsor s2", since: 1953, lastYear: 1955 }] });
    expect(all(input({ teams: [ends] }), 3).map((p) => p.change.lineup)).toEqual(["SPONSOR_LEAVE", "SPONSOR_LEAVE", "SPONSOR_LEAVE"]);
  });

  it("odds and the equipment effect", () => {
    expect(sponsorLeaveChance({ sponsorEnds: true, form: 80, starts: 20, regular: 5, seasons: 1 })).toBe(1);
    expect(sponsorLeaveChance({ sponsorEnds: false, form: 60, starts: 20, regular: 5, seasons: 2 })).toBe(0);
    expect(sponsorLeaveChance({ sponsorEnds: false, form: 20, starts: 20, regular: 5, seasons: 2 })).toBeGreaterThan(sponsorLeaveChance({ sponsorEnds: false, form: 30, starts: 20, regular: 5, seasons: 2 }));
    const joined = { startYear: 1956, endYear: null, joinedInUniverse: true, endedInUniverse: false };
    const real = { startYear: 1950, endYear: null, joinedInUniverse: false, endedInUniverse: false };
    const lost = { startYear: 1950, endYear: 1955, joinedInUniverse: false, endedInUniverse: true };
    expect(sponsorEquipmentDelta([joined], 1955)).toBe(0);
    expect(sponsorEquipmentDelta([joined], 1956)).toBe(SPONSOR_GAIN);
    expect(sponsorEquipmentDelta([real], 1956)).toBe(0);
    expect(sponsorEquipmentDelta([lost], 1956)).toBe(-SPONSOR_LOSS);
    expect(sponsorEquipmentDelta([lost], 1957)).toBe(-SPONSOR_LOSS);
    expect(sponsorEquipmentDelta([lost], 1958)).toBe(0);
    expect(sponsorEquipmentDelta([lost, joined], 1956)).toBe(SPONSOR_GAIN);
    expect(sponsorEquipmentDelta([joined, { ...joined }], 1960)).toBe(5);
  });
});

describe("manufacturers entering and leaving", () => {
  const make = (id: string, over: Partial<SillyMake> = {}): SillyMake => ({ id, name: `Make ${id}`, universe: form(80, 0, 45), raced: true, firstYear: null, lastYear: null, state: null, ...over });
  const all = (i: SillyInput, n = 30) => Array.from({ length: n }, (_, k) => proposeSillySeason({ ...i, seed: `MK${k}` })).flat().filter((p) => p.kind === "MANUFACTURER_CHANGE");

  it("a winning make without a factory program may start one; a poor one with a program may withdraw", () => {
    const enters = all(input({ makes: [make("m1", { universe: form(80, 8, 70) })] }));
    expect(enters.length).toBeGreaterThan(0);
    for (const p of enters) expect(p.change).toEqual({ lineup: "MAKE_ENTER", season: 1956, manufacturerId: "m1", teamId: null });
    const leaves = all(input({ makes: [make("m2", { universe: form(80, 0, 20), state: { move: "ENTER", since: 1954 } })] }));
    expect(leaves.length).toBeGreaterThan(0);
    for (const p of leaves) expect(p.change).toEqual({ lineup: "MAKE_WITHDRAW", season: 1956, manufacturerId: "m2" });
    // An average make: nothing.
    expect(all(input({ makes: [make("m3")] }))).toEqual([]);
  });

  it("a make that did not race enters only within its register years, signing a team that did well", () => {
    const strong = team("t1", { name: "Strong Team", universe: form(20, 5, 75), makeId: "other" });
    const unknownYears = make("m1", { raced: false, universe: form(0, 0, 0) });
    expect(all(input({ teams: [strong], makes: [unknownYears] }))).toEqual([]);
    expect(all(input({ teams: [strong], makes: [make("m2", { raced: false, universe: form(0, 0, 0), firstYear: 1960 })] }))).toEqual([]);
    const ok = all(input({ teams: [strong], makes: [make("m3", { name: "Real Make", raced: false, universe: form(0, 0, 0), firstYear: 1950 })] }), 40);
    expect(ok.length).toBeGreaterThan(0);
    for (const p of ok) {
      expect(p.change).toEqual({ lineup: "MAKE_ENTER", season: 1956, manufacturerId: "m3", teamId: "t1" });
      expect(p.title).toBe("Real Make enters with Strong Team for 1956");
    }
  });

  it("a make whose years end withdraws; none before the factory era", () => {
    expect(all(input({ makes: [make("m1", { lastYear: 1955 })] }), 3).map((p) => p.change.lineup)).toEqual(["MAKE_WITHDRAW", "MAKE_WITHDRAW", "MAKE_WITHDRAW"]);
    expect(all(input({ year: 1949, makes: [make("m1", { universe: form(80, 8, 70), lastYear: 1949 })] }))).toEqual([]);
  });

  it("state and rating effect", () => {
    expect(factoryState([], 1960)).toBeNull();
    const rows = [{ year: 1955, move: "ENTER" as const }, { year: 1958, move: "WITHDRAW" as const }];
    expect(factoryState(rows, 1954)).toBeNull();
    expect(factoryState(rows, 1956)).toEqual({ move: "ENTER", since: 1955 });
    expect(factoryState(rows, 1960)).toEqual({ move: "WITHDRAW", since: 1958 });
    expect(factoryDeltas(rows, 1956)).toEqual({ enginePerformance: 4, strength: 4, reliability: 3 });
    expect(factoryDeltas(rows, 1958)).toEqual({ enginePerformance: -4, strength: -4, reliability: -3 });
    expect(withdrawChance({ endsBefore: true, inUniverseProgram: false, form: 90, starts: 1, regular: 10, wins: 9 })).toBe(1);
    expect(enterChance({ raced: true, form: 70, wins: 0, starts: 80, regular: 10, withdrawnFor: 1 })).toBe(0);
  });
});

describe("rule changes and the schedule", () => {
  const all = (i: SillyInput, n = 30) => Array.from({ length: n }, (_, k) => proposeSillySeason({ ...i, seed: `RT${k}` })).flat().filter((p) => p.kind === "RULE_CHANGE" || p.kind === "TRACK_CHANGE");
  const mk = (id: string, wins: number): SillyMake => ({ id, name: `Make ${id}`, universe: form(80, wins, 50), raced: true, firstYear: null, lastYear: null, state: null });

  it("a make winning at least half the races may be limited for a season", () => {
    const p = all(input({ year: 1948, makes: [mk("m1", 11), mk("m2", 9)] }));
    expect(p.length).toBeGreaterThan(0);
    for (const x of p) expect(x.change).toEqual({ lineup: "RULE_MAKE_LIMIT", season: 1949, manufacturerId: "m1" });
    expect(all(input({ makes: [mk("m1", 9)] }))).toEqual([]);
  });

  it("a dominant team may bring parity rules, but not again within three seasons", () => {
    const t = team("t1", { name: "Top Team", universe: form(20, 9, 80) });
    const p = all(input({ teams: [t] }));
    expect(p.length).toBeGreaterThan(0);
    for (const x of p) expect(x.change).toEqual({ lineup: "RULE_PARITY", season: 1956 });
    expect(all(input({ teams: [t], rules: [{ kind: "PARITY", year: 1954, endYear: null, manufacturerId: null }] }))).toEqual([]);
  });

  it("tracks leave after a death or a closure, and real tracks join", () => {
    const schedule = {
      next: [{ id: "a", name: "Track A", closedYear: null }, { id: "b", name: "Track B", closedYear: 1955 }, { id: "c", name: "Track C", closedYear: null }],
      deaths: [{ trackId: "a", trackName: "Track A", driverName: "Some Driver" }],
      candidates: [{ id: "d", name: "Track D", why: "RETURN" as const, lastYear: 1953, laterYear: null, date: "1956-06-10", laps: 200, raceName: "D 200" }],
    };
    const p = all(input({ schedule }), 40);
    const byTrack = (id: string) => p.filter((x) => "trackId" in x.change && x.change.trackId === id);
    expect(byTrack("b").length).toBe(40);
    expect(byTrack("a").length).toBeGreaterThan(0);
    expect(byTrack("a").length).toBeLessThan(40);
    expect(byTrack("c")).toEqual([]);
    expect(byTrack("d").length).toBeGreaterThan(0);
    expect(byTrack("d")[0]!.change).toEqual({ lineup: "TRACK_JOIN", season: 1956, trackId: "d", date: "1956-06-10", laps: 200, name: "D 200" });
    expect(byTrack("a")[0]!.whatHappened).toBe("Some Driver died at Track A in 1955 in this universe.");
  });

  it("effects and dates", () => {
    const rules = [{ kind: "MAKE_LIMIT" as const, year: 1956, endYear: 1956, manufacturerId: "m1" }, { kind: "PARITY" as const, year: 1957, endYear: null, manufacturerId: null }];
    expect(makeLimitDeltas(rules, "m1", 1956)).toEqual({ enginePerformance: -5, strength: -3 });
    expect(makeLimitDeltas(rules, "m1", 1957)).toEqual({});
    expect(makeLimitDeltas(rules, "m2", 1956)).toEqual({});
    expect(parityWeight(40, rules, 1956)).toBe(40);
    expect(parityWeight(40, rules, 1960)).toBe(35);
    expect(parityWeight(12, rules, 1960)).toBe(10);
    expect(scheduleDate("1953-06-10", 1956, [])).toBe("1956-06-10");
    expect(scheduleDate("1953-06-10", 1956, ["1956-06-10", "1956-06-11"])).toBe("1956-06-12");
  });
});

describe("crew chiefs", () => {
  const all = (i: SillyInput, n = 40) => Array.from({ length: n }, (_, k) => proposeSillySeason({ ...i, seed: `CC${k}` })).flat().filter((p) => p.kind === "CREW_CHIEF_CHANGE");
  const chief = (id: string, over: Partial<SillyChief> = {}): SillyChief => ({ id, name: `Chief ${id}`, teamId: "mid", since: null, rating: 2, ...over });

  it("a crew chief may leave a team after a poor season, sometimes for a team that did well and has none", () => {
    const teams = [team("poor", { universe: form(20, 0, 20) }), team("good", { universe: form(20, 4, 80) }), team("mid")];
    const p = all(input({ teams, crewChiefs: [chief("c1", { teamId: "poor", since: 1950 })] }));
    expect(p.length).toBeGreaterThan(0);
    for (const x of p) {
      expect(x.personId).toBe("c1");
      expect(x.change).toMatchObject({ lineup: "CREW_CHIEF_MOVE", season: 1956, personId: "c1", fromTeamId: "poor" });
      expect([null, "good"]).toContain((x.change as { toTeamId: string | null }).toTeamId);
    }
    expect(p.some((x) => (x.change as { toTeamId: string | null }).toTeamId === "good")).toBe(true);
    // A crew chief at a team that did fine stays.
    expect(all(input({ teams, crewChiefs: [chief("c1", { teamId: "mid", since: 1954 })] }))).toEqual([]);
  });

  it("ratings and the effect on a team's preparation", () => {
    expect(chiefRating({ starts: 9, top5: 9, wins: 9 })).toBe(0);
    expect(chiefRating({ starts: 20, top5: 4, wins: 0 })).toBe(0);
    expect(chiefRating({ starts: 20, top5: 10, wins: 3 })).toBe(4);
    expect(chiefRating({ starts: 20, top5: 0, wins: 0 })).toBe(-3);
    const ratings = new Map([["a", 4]]);
    const joined = { personId: "a", startYear: 1960, endYear: null, realEndYear: null, joinedInUniverse: true, endedInUniverse: false };
    expect(chiefPreparationDelta([joined], ratings, 1959)).toBe(0);
    expect(chiefPreparationDelta([joined], ratings, 1961)).toBe(4);
    const left = { personId: "a", startYear: 1950, endYear: 1959, realEndYear: 1962, joinedInUniverse: false, endedInUniverse: true };
    expect(chiefPreparationDelta([left], ratings, 1959)).toBe(0);
    expect(chiefPreparationDelta([left], ratings, 1962)).toBe(-4);
    expect(chiefPreparationDelta([left], ratings, 1963)).toBe(0);
    expect(chiefPreparationDelta([{ ...left, realEndYear: null }], ratings, 1961)).toBe(-4);
    expect(chiefPreparationDelta([{ ...left, realEndYear: null }], ratings, 1962)).toBe(0);
  });
});

describe("teams switching makes", () => {
  const all = (i: SillyInput, n = 150) => Array.from({ length: n }, (_, k) => proposeSillySeason({ ...i, seed: `MS${k}` })).flat().filter((p) => p.change.lineup === "TEAM_MAKE_SWITCH");
  const mk = (id: string, avg: number, over: Partial<SillyMake> = {}): SillyMake => ({ id, name: `Make ${id}`, universe: form(40, 2, avg), raced: true, firstYear: null, lastYear: null, state: null, ...over });

  it("a struggling team may switch to the make doing clearly better", () => {
    const makes = [mk("slow", 40), mk("fast", 70), mk("mid", 55)];
    const p = all(input({ makes, teams: [team("t", { universe: form(20, 0, 20), makeId: "slow" })] }));
    expect(p.length).toBeGreaterThan(0);
    for (const x of p) expect(x.change).toEqual({ lineup: "TEAM_MAKE_SWITCH", season: 1956, teamId: "t", fromManufacturerId: "slow", toManufacturerId: "fast" });
    expect(p[0]!.kind).toBe("MANUFACTURER_CHANGE");
    // A team doing fine, or one already on the best make, stays.
    expect(all(input({ makes, teams: [team("t", { makeId: "slow" })] }))).toEqual([]);
    expect(all(input({ makes: [mk("slow", 40), mk("fast", 44)], teams: [team("t", { universe: form(20, 0, 20), makeId: "slow" })] }))).toEqual([]);
  });

  it("a team whose make's factory withdrew may switch, but never to a withdrawn make or one outside its years", () => {
    const makes = [mk("gone", 60, { state: { move: "WITHDRAW", since: 1955 } }), mk("old", 90, { lastYear: 1955 }), mk("ok", 50)];
    const p = all(input({ makes, teams: [team("t", { makeId: "gone" })] }));
    expect(p.length).toBeGreaterThan(0);
    for (const x of p) expect(x.change).toMatchObject({ fromManufacturerId: "gone", toManufacturerId: "ok" });
  });

  describe("Grand National drivers earn Cup opportunities", () => {
    const prospect = (id: string, over: Partial<SillyProspect> = {}): SillyProspect => ({ id, name: `Prospect ${id}`, form: form(26, 6, 80), position: 1, races: 26, ride: ride("gnteam", "22", 26), teamName: "GN Team", cupNextRaces: 0, series: "Grand National", ...over });
    // A Cup driver who struggled, in a car he does not own.
    const strugglers = () => [driver("s", { universe: form(20, 0, 25), real: form(20, 0, 50), ride: ride("cup", "5"), next: ride("cup", "5") })];
    // Many seeds: a champion's case is acted on most offseasons, a weak season never.
    const seeds = Array.from({ length: 40 }, (_, i) => `seed-${i}`);

    it("weighs form, wins and the championship; too few starts or an ordinary season make no case", () => {
      expect(promotionStrength({ form: form(26, 6, 80), position: 1, races: 26 })).toBeGreaterThan(20);
      expect(promotionStrength({ form: form(26, 0, 48), position: 12, races: 26 })).toBe(0);
      expect(promotionStrength({ form: form(5, 3, 95), position: null, races: 26 })).toBe(0);
      expect(promotionChance(2, 1)).toBe(0.6);
      expect(promotionChance(40, 2)).toBe(0.9);
    });
    it("puts a strong Grand National driver in a struggling Cup driver's seat", () => {
      const out = seeds.map((seed) => proposeSillySeason(input({ seed, drivers: strugglers(), teams: [team("cup")], prospects: [prospect("p")] })));
      const seat = out.flat().find((x) => x.change.lineup === "SEAT");
      expect(seat?.change).toEqual({ lineup: "SEAT", season: 1956, driverId: "p", teamId: "cup", carNumber: "5" });
      expect(seat?.kind).toBe("DRIVER_TEAM_CHANGE");
      expect(out.filter((p) => p.length).length).toBeGreaterThan(seeds.length / 2);
    });
    it("offers a part-time Cup schedule with the Grand National team when no seat opens", () => {
      const out = seeds.flatMap((seed) => proposeSillySeason(input({ seed, prospects: [prospect("p")] })));
      expect(out[0]?.change).toEqual({ lineup: "ADD", season: 1956, driverId: "p", teamId: "gnteam", carNumber: "22", manufacturerId: null, races: PROMOTION_RACES });
      expect(out[0]?.title).toContain("Cup chance");
    });
    it("passes over ordinary seasons, Cup regulars and decided drivers", () => {
      const none = (p: SillyProspect, settled: string[] = []) => seeds.every((seed) => proposeSillySeason(input({ seed, drivers: strugglers(), teams: [team("cup")], prospects: [p], settledIds: settled })).every((x) => x.personId !== p.id));
      expect(none(prospect("p", { form: form(26, 0, 46), position: 9 }))).toBe(true);
      expect(none(prospect("p", { cupNextRaces: 20 }))).toBe(true);
      expect(none(prospect("p"), ["p"])).toBe(true);
    });
    it("changes nothing for a season without Grand National drivers", () => {
      expect(proposeSillySeason({ ...rise(), prospects: [] })).toEqual(proposeSillySeason(rise()));
    });
  });
});
