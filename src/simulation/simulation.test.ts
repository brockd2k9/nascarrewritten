import { describe, expect, it } from "vitest";
import { ATTRIBUTES, feederValue, ratingInputSchema, ratingsForSeries, ratingsForYear, periodsOverlap, type RatingRow } from "./attributes";
import { parseParticipants, raceRunConfigSchema } from "./config";
import { deriveProposals } from "./consequences";
import { eraForYear, eraOverlap, eraSettingsSchema, resolveEra, type EraRow } from "./era";
import { car, field, NO_ERA, raceConfig, rated, snapshot } from "./fixtures";
import { simulateRace } from "./race";
import { effectiveRelationships, relationshipFactor, type RelationshipRow } from "./relationships";
import { createRng } from "./rng";
import { checkRace, checksum, runSimulation } from "./run";
import { MODEL_VERSION, type RaceSimInput } from "./types";
import { describeRepeated, repeatedCarNumbers } from "./duplicates";
import { formatInterval } from "./interval";
import { estimatedSpeedMph } from "./lap-time";
import { cautionRows } from "./cautions";

const raceInput = (over: Partial<RaceSimInput> = {}): RaceSimInput => ({
  seed: "SEED-1",
  modelVersion: MODEL_VERSION,
  race: raceConfig(),
  era: resolveEra(null),
  cars: field(20),
  relationships: [],
  ...over,
});

describe("seeded random numbers", () => {
  it("repeats exactly for the same seed and differs for another", () => {
    const a = createRng("abc");
    const b = createRng("abc");
    const c = createRng("abd");
    const sa = Array.from({ length: 50 }, () => a.next());
    expect(Array.from({ length: 50 }, () => b.next())).toEqual(sa);
    expect(Array.from({ length: 50 }, () => c.next())).not.toEqual(sa);
    for (const v of sa) expect(v >= 0 && v < 1).toBe(true);
  });
});

describe("determinism", () => {
  it("identical inputs and seed produce identical results", async () => {
    const a = await runSimulation(snapshot({ seed: "SAME" }));
    const b = await runSimulation(snapshot({ seed: "SAME" }));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(checksum(a.races)).toBe(checksum(b.races));
  });

  it("different seeds can produce different results", async () => {
    const outcomes = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const r = await runSimulation(snapshot({ seed: `S${i}` }));
      outcomes.add(r.races[0]!.results.map((c) => c.key).join(","));
    }
    expect(outcomes.size).toBeGreaterThan(1);
  });

  it("records the model version and refuses to replay another model's snapshot", async () => {
    const r = await runSimulation(snapshot());
    expect(r.modelVersion).toBe(MODEL_VERSION);
    expect(r.races[0]!.modelVersion).toBe(MODEL_VERSION);
    await expect(runSimulation({ ...snapshot(), modelVersion: "sim-0.9.0" })).rejects.toThrow(/cannot be reproduced exactly/);
  });

  it("does not depend on the order of unrelated relationships or object key order", () => {
    const r1 = simulateRace(raceInput());
    const shuffled = raceInput();
    shuffled.cars = shuffled.cars.map((c) => ({ ...c, driver: Object.fromEntries(Object.entries(c.driver).reverse()) }));
    expect(JSON.stringify(simulateRace(shuffled).results)).toBe(JSON.stringify(r1.results));
  });
});

describe("driver ratings", () => {
  const rows: RatingRow[] = [
    { attribute: "rawSpeed", value: 60, seasonFrom: 1949, seasonTo: 1951, basis: "ESTIMATED" },
    { attribute: "rawSpeed", value: 75, seasonFrom: 1952, seasonTo: null, basis: "ESTIMATED" },
    { attribute: "aggression", value: 40, seasonFrom: 1955, seasonTo: null, basis: "DOCUMENTED" },
  ];

  it("uses the value in force for the season", () => {
    expect(ratingsForYear(rows, 1950).rawSpeed?.value).toBe(60);
    expect(ratingsForYear(rows, 1952).rawSpeed?.value).toBe(75);
    expect(ratingsForYear(rows, 1970).rawSpeed?.value).toBe(75);
  });

  it("never lets a later season's value leak backwards (historical dates respected)", () => {
    expect(ratingsForYear(rows, 1948).rawSpeed).toBeUndefined();
    expect(ratingsForYear(rows, 1954).aggression).toBeUndefined();
  });

  it("leaves missing attributes unknown (not zero) and labels the neutral value as an assumption", () => {
    const resolved = ratingsForYear([], 1950);
    expect(resolved).toEqual({});
    const res = simulateRace(raceInput({ cars: [car(1), car(2), car(3)] }));
    expect(res.factors.every((f) => f.unknownRatings.includes("driver.rawSpeed"))).toBe(true);
    expect(res.assumptions.some((a) => /ratings unknown/.test(a) && /neutral value 50/.test(a))).toBe(true);
    // An unknown driver is not treated as the slowest: he is neutral.
    const vsWeak = simulateRace(raceInput({ cars: [car(1), car(2, { rawSpeed: 1 })] }));
    expect(vsWeak.factors[0]!.pace).toBeGreaterThan(vsWeak.factors[1]!.pace);
  });

  it("accepts only whole numbers 1–100 and requires provenance", () => {
    const ok = { attribute: "rawSpeed", value: 70, seasonFrom: 1950, seasonTo: null, basis: "ESTIMATED" as const, explanation: "Won often on dirt", researchId: null };
    expect(ratingInputSchema.safeParse(ok).success).toBe(true);
    expect(ratingInputSchema.safeParse({ ...ok, value: 0 }).success).toBe(false);
    expect(ratingInputSchema.safeParse({ ...ok, value: 101 }).success).toBe(false);
    expect(ratingInputSchema.safeParse({ ...ok, value: 50.5 }).success).toBe(false);
    expect(ratingInputSchema.safeParse({ ...ok, explanation: null }).success).toBe(false);
    expect(ratingInputSchema.safeParse({ ...ok, basis: "DOCUMENTED", explanation: null }).success).toBe(false);
    expect(ratingInputSchema.safeParse({ ...ok, basis: "DOCUMENTED", researchId: "r1" }).success).toBe(true);
    expect(ratingInputSchema.safeParse({ ...ok, seasonTo: 1949 }).success).toBe(false);
  });

  it("detects overlapping periods", () => {
    expect(periodsOverlap({ seasonFrom: 1950, seasonTo: 1955 }, { seasonFrom: 1955, seasonTo: null })).toBe(true);
    expect(periodsOverlap({ seasonFrom: 1950, seasonTo: 1954 }, { seasonFrom: 1955, seasonTo: null })).toBe(false);
  });

  it("covers the required driver, personality, experience, team, make and track attributes", () => {
    const keys = new Set(ATTRIBUTES.map((a) => `${a.subject}:${a.key}`));
    for (const k of ["rawSpeed", "qualifying", "racecraft", "passing", "defense", "consistency", "adaptability", "conservation", "aggression", "patience", "confidence", "composure", "riskTolerance", "sportsmanship", "leadership", "determination", "careerExperience", "dirtExperience", "pavedExperience", "stockCarExperience"]) {
      expect(keys.has(`DRIVER:${k}`), k).toBe(true);
    }
    for (const k of ["equipment", "preparation", "finances", "reliability", "development", "morale", "stability", "driverPriority", "makeSupport"]) expect(keys.has(`TEAM:${k}`), k).toBe(true);
    for (const k of ["enginePerformance", "reliability", "technical", "factoryInvolvement", "financialSupport", "strength"]) expect(keys.has(`MANUFACTURER:${k}`), k).toBe(true);
    for (const k of ["passingDifficulty", "roughness", "mechanicalStress", "weatherSensitivity", "width"]) expect(keys.has(`TRACK_LAYOUT:${k}`), k).toBe(true);
  });
});

describe("historical eras", () => {
  const era = (over: Partial<EraRow>): EraRow => ({ id: "e", name: "Early", startYear: 1948, endYear: 1955, settings: {}, ...over });

  it("leaves unestablished settings unknown and lists the defaults used as assumptions", () => {
    const r = resolveEra(era({ settings: { qualifyingFormat: { value: "DRAW", basis: "DOCUMENTED", note: null } } }));
    expect(r.qualifyingFormat).toBe("DRAW");
    expect(r.assumed).not.toContain("qualifyingFormat");
    expect(r.assumed).toContain("mechanicalFailureRate");
  });

  it("validates values and requires a note for estimates", () => {
    expect(eraSettingsSchema.safeParse({ fieldSpread: { value: 70, basis: "ESTIMATED", note: "Wide range of equipment" } }).success).toBe(true);
    expect(eraSettingsSchema.safeParse({ fieldSpread: { value: 70, basis: "ESTIMATED", note: null } }).success).toBe(false);
    expect(eraSettingsSchema.safeParse({ fieldSpread: { value: 170, basis: "DOCUMENTED" } }).success).toBe(false);
    expect(eraSettingsSchema.safeParse({ mechanicalFailureRate: { value: 210, basis: "ESTIMATED", note: "Real breakdowns" } }).success).toBe(true);
    expect(eraSettingsSchema.safeParse({ mechanicalFailureRate: { value: 500, basis: "DOCUMENTED" } }).success).toBe(false);
    expect(eraSettingsSchema.safeParse({ qualifyingFormat: { value: "SHOOTOUT", basis: "DOCUMENTED" } }).success).toBe(false);
    expect(eraSettingsSchema.safeParse({ warpDrive: { value: 1, basis: "DOCUMENTED" } }).success).toBe(false);
  });

  it("spreads the field when the era says cars fell off the lead lap, and changes nothing otherwise", () => {
    const { fieldGaps: _, ...before } = resolveEra(null);
    const plain = simulateRace(raceInput());
    // Runs stored before the setting existed replay the same.
    expect(JSON.stringify(simulateRace(raceInput({ era: before })).results)).toBe(JSON.stringify(plain.results));
    const onLeadLap = (fieldGaps: number) => {
      let n = 0;
      for (let i = 0; i < 10; i++) {
        const r = simulateRace(raceInput({ seed: `GAP-${i}`, race: raceConfig({ scheduledLaps: 200 }), era: { ...resolveEra(null), fieldGaps } })).results;
        n += r.filter((c) => c.lapsCompleted === r[0]!.lapsCompleted).length;
      }
      return n / 10;
    };
    expect(onLeadLap(8)).toBeLessThan(4);
    expect(onLeadLap(0)).toBeGreaterThan(8);
  });

  it("finds the era for a year and refuses overlaps", () => {
    const eras = [era({ id: "a", startYear: 1948, endYear: 1955 }), era({ id: "b", name: "Late", startYear: 1956, endYear: 1971 })];
    expect(eraForYear(eras, 1960)?.id).toBe("b");
    expect(eraForYear(eras, 1980)).toBeNull();
    expect(eraOverlap(eras, { startYear: 1955, endYear: 1960 })?.id).toBe("a");
    expect(eraOverlap(eras, { id: "a", startYear: 1948, endYear: 1955 })).toBeNull();
  });

  it("makes 1949 and 1975 behave differently through their settings", () => {
    const early = resolveEra(era({ settings: { qualifyingFormat: { value: "DRAW", basis: "DOCUMENTED" }, cautionsUsed: { value: false, basis: "ESTIMATED", note: "Test era" } } }));
    const r = simulateRace(raceInput({ era: early }));
    expect(r.poleMethod).toBe("DRAW");
    expect(r.results.every((c) => c.qualifyingPosition === null)).toBe(true);
    expect(r.cautions).toBe(0);
    const modern = simulateRace(raceInput());
    expect(modern.poleMethod).toBe("QUALIFYING");
  });
});

describe("race simulation", () => {
  it("a car never leads more laps than it completes, even after a long repair late in a short race", async () => {
    const era = { ...resolveEra(NO_ERA), mechanicalFailureRate: 400 };
    for (let i = 0; i < 80; i++) {
      const rep = await runSimulation(snapshot({ seed: `SHORT-${i}`, era, race: { scheduledLaps: 39, lengthMiles: 4.1 } }));
      const r = rep.races[0]!;
      expect(checkRace(r), `seed SHORT-${i}`).toEqual([]);
    }
  });

  it("produces a valid, complete race (positions, laps, leaders, statuses)", async () => {
    const rep = await runSimulation(snapshot({ seed: "VALID" }));
    const r = rep.races[0]!;
    expect(checkRace(r)).toEqual([]);
    expect(rep.validation.ok).toBe(true);
    expect(r.results.filter((c) => c.outcome !== "DID_NOT_QUALIFY").map((c) => c.finishPosition)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(r.lapLeaders[0]!.fromLap).toBe(1);
    expect(r.lapLeaders[r.lapLeaders.length - 1]!.toLap).toBe(r.actualLaps);
    for (const c of r.results) {
      expect(c.lapsCompleted! <= r.actualLaps).toBe(true);
      if (c.outcome === "DNF") expect(c.status).not.toBe("Running");
    }
  });

  it("is driven by performance, not random order: the strongest car wins far more often", async () => {
    const wins = new Map<string, number>();
    for (let i = 0; i < 80; i++) {
      const r = simulateRace(raceInput({ seed: `P${i}` }));
      wins.set(r.winnerKey!, (wins.get(r.winnerKey!) ?? 0) + 1);
    }
    expect(wins.get("car1") ?? 0).toBeGreaterThan(15);
    expect(wins.get("car20") ?? 0).toBe(0);
  });

  it("lets reliability matter: fragile cars retire more", () => {
    let fragile = 0;
    let sturdy = 0;
    for (let i = 0; i < 200; i++) {
      const cars = [...Array.from({ length: 10 }, (_, j) => car(j + 1, {}, { reliability: 5, preparation: 10 })), ...Array.from({ length: 10 }, (_, j) => car(j + 11, {}, { reliability: 95, preparation: 90 }))];
      const r = simulateRace(raceInput({ seed: `R${i}`, cars }));
      fragile += r.results.filter((c) => Number(c.key.slice(3)) <= 10 && c.statusCategory === "MECHANICAL").length;
      sturdy += r.results.filter((c) => Number(c.key.slice(3)) > 10 && c.statusCategory === "MECHANICAL").length;
    }
    expect(fragile).toBeGreaterThan(sturdy * 1.5);
  });

  it("limits the field and records non-qualifiers", () => {
    const r = simulateRace(raceInput({ race: raceConfig({ maxStarters: 15 }) }));
    expect(r.results.filter((c) => c.outcome === "DID_NOT_QUALIFY")).toHaveLength(5);
    expect(r.results.filter((c) => c.outcome === "DID_NOT_QUALIFY").every((c) => c.finishPosition === null && c.lapsCompleted === null)).toBe(true);
  });

  it("labels unknown conditions as assumptions instead of inventing weather", () => {
    const r = simulateRace(raceInput({ race: raceConfig({ conditions: { temperatureF: null, precipitation: null, trackCondition: null, visibility: null, wind: null } }) }));
    expect(r.assumptions.some((a) => /Precipitation unknown/.test(a) && /not a weather record/.test(a))).toBe(true);
    expect(r.assumptions.some((a) => /Temperature unknown/.test(a))).toBe(true);
  });

  it("can stop a race for heavy rain, and says it is simulated", () => {
    let stopped = null as ReturnType<typeof simulateRace> | null;
    for (let i = 0; i < 20 && !stopped; i++) {
      const r = simulateRace(raceInput({ seed: `W${i}`, race: raceConfig({ conditions: { temperatureF: 70, precipitation: "HEAVY", trackCondition: "WET", visibility: "REDUCED", wind: "CALM" } }) }));
      if (r.shortened) stopped = r;
    }
    expect(stopped).not.toBeNull();
    expect(stopped!.shortenedReason).toMatch(/simulated/);
    expect(stopped!.actualLaps).toBeLessThan(200);
    expect(checkRace(stopped!)).toEqual([]);
  });

  it("classifies incidents and never labels anything intentional", () => {
    const classes = new Set<string>();
    for (let i = 0; i < 40; i++) for (const e of simulateRace(raceInput({ seed: `I${i}`, cars: field(30) })).events) {
      classes.add(e.classification);
      expect(e.confidence).toBe("SIMULATED");
      expect(e.lap).toBeGreaterThan(0);
      expect(e.description.length).toBeGreaterThan(0);
      if (e.classification === "CONTACT") expect(String(e.context.note)).toMatch(/never infers intent/);
    }
    for (const c of ["MECHANICAL_FAILURE", "DRIVER_ERROR", "CAUTION"]) expect(classes.has(c), c).toBe(true);
    expect([...classes].some((c) => /INTENT|MISCONDUCT/.test(c))).toBe(false);
  });

  it("simulates a large field over a long race quickly", async () => {
    const t = Date.now();
    const rep = await runSimulation(snapshot({ cars: field(60), race: { scheduledLaps: 500, lengthMiles: 1 } }));
    expect(Date.now() - t).toBeLessThan(5000);
    expect(rep.validation.ok).toBe(true);
    expect(rep.races[0]!.results).toHaveLength(60);
  });
});

describe("points through the archive's engine", () => {
  it("scores the simulated race with the NASCAR Rewritten system (100 for a win, +1 led, +1 most led, +5 pole)", async () => {
    const rep = await runSimulation(snapshot({ seed: "PTS" }));
    const r = rep.races[0]!;
    const w = r.results[0]!;
    const mostLed = Math.max(...r.results.map((c) => c.lapsLed));
    const expected = 100 + (w.lapsLed > 0 ? 1 : 0) + (w.lapsLed === mostLed ? 1 : 0) + (r.poleKey === w.key ? 5 : 0);
    expect(w.driverPoints).toBe(expected);
    expect(r.results.find((c) => c.finishPosition === 11)!.driverPoints).toBe((r.results.find((c) => c.finishPosition === 11)!.lapsLed > 0 ? 1 : 0) + (r.poleKey === r.results.find((c) => c.finishPosition === 11)!.key ? 5 : 0));
    expect(rep.driverStandings[0]!.points).toBe(Math.max(...r.results.map((c) => c.driverPoints ?? 0)));
  });

  it("produces no points (and says so) without a points system", async () => {
    const rep = await runSimulation(snapshot({ points: { driver: null, owner: null, systemName: null } }));
    expect(rep.driverStandings).toEqual([]);
    expect(rep.assumptions.some((a) => /No points system/.test(a))).toBe(true);
  });
});

describe("relationships", () => {
  const row = (over: Partial<RelationshipRow>): RelationshipRow => ({
    id: "r1",
    driverAId: "p1",
    driverBId: "p2",
    type: "RIVALRY",
    mutual: true,
    intensity: 80,
    respect: 20,
    tension: 80,
    startYear: 1950,
    endYear: null,
    status: "ACTIVE",
    decision: "APPROVED",
    events: [],
    ...over,
  });

  it("applies mutual relationships both ways and one-sided ones from A only", () => {
    expect(effectiveRelationships([row({})], 1955).map((r) => `${r.fromId}>${r.toId}`)).toEqual(["p1>p2", "p2>p1"]);
    expect(effectiveRelationships([row({ mutual: false })], 1955).map((r) => `${r.fromId}>${r.toId}`)).toEqual(["p1>p2"]);
  });

  it("ignores proposed, rejected, dormant, resolved and out-of-span relationships", () => {
    expect(effectiveRelationships([row({ decision: "PROPOSED", status: "PROPOSED" })], 1955)).toEqual([]);
    expect(effectiveRelationships([row({ decision: "REJECTED", status: "REJECTED" })], 1955)).toEqual([]);
    expect(effectiveRelationships([row({ status: "DORMANT" })], 1955)).toEqual([]);
    expect(effectiveRelationships([row({ status: "RESOLVED" })], 1955)).toEqual([]);
    expect(effectiveRelationships([row({})], 1949)).toEqual([]);
    expect(effectiveRelationships([row({ endYear: 1952 })], 1955)).toEqual([]);
  });

  it("moves tension and respect by events up to the season only", () => {
    const r = row({ tension: 50, events: [{ year: 1952, tensionDelta: 10, respectDelta: -5 }, { year: 1960, tensionDelta: 30, respectDelta: 0 }] });
    expect(effectiveRelationships([r], 1955)[0]).toMatchObject({ tension: 60, respect: 15 });
    expect(effectiveRelationships([r], 1960)[0]).toMatchObject({ tension: 90 });
  });

  it("keeps unknown tension unknown when nothing moved it", () => {
    expect(effectiveRelationships([row({ tension: null, respect: null })], 1955)[0]).toMatchObject({ tension: null, respect: null });
  });

  it("bounds a relationship's influence", () => {
    const feud = relationshipFactor({ id: "x", fromId: "a", toId: "b", type: "PERSONAL_FEUD", intensity: 100, tension: 100, respect: 1 });
    expect(feud.contact).toBeLessThanOrEqual(2);
    expect(feud.aggression).toBeLessThanOrEqual(1.4);
    const friends = relationshipFactor({ id: "x", fromId: "a", toId: "b", type: "FRIENDS", intensity: 80, tension: null, respect: 90 });
    expect(friends.contact).toBeLessThan(1);
    expect(relationshipFactor(undefined)).toEqual({ aggression: 1, contact: 1 });
  });

  it("a rivalry influences behavior without forcing incidents", () => {
    // Two evenly matched drivers who race each other all day.
    const cars = [car(1, { rawSpeed: 70, aggression: 70 }), car(2, { rawSpeed: 70, aggression: 70 }), ...field(10).slice(2)];
    const rivalry = effectiveRelationships([row({ type: "PERSONAL_FEUD", tension: 95, respect: 5, intensity: 95 })], 1955);
    const dormant = effectiveRelationships([row({ type: "PERSONAL_FEUD", tension: 95, respect: 5, intensity: 95, status: "DORMANT" })], 1955);
    let withRival = 0;
    let without = 0;
    let dormantCount = 0;
    let racesWithoutContact = 0;
    const between = (ev: { personIds: string[] }) => ev.personIds.includes("p1") && ev.personIds.includes("p2");
    for (let i = 0; i < 150; i++) {
      const race = raceConfig({ track: rated({ passingDifficulty: 80, width: 20 }) });
      const a = simulateRace(raceInput({ seed: `RV${i}`, cars, race, relationships: rivalry })).events.filter(between).length;
      withRival += a;
      if (a === 0) racesWithoutContact++;
      without += simulateRace(raceInput({ seed: `RV${i}`, cars, race })).events.filter(between).length;
      dormantCount += simulateRace(raceInput({ seed: `RV${i}`, cars, race, relationships: dormant })).events.filter(between).length;
    }
    expect(withRival).toBeGreaterThan(without);
    expect(racesWithoutContact).toBeGreaterThan(75); // most races still pass without contact between them
    expect(dormantCount).toBe(without); // a dormant rivalry behaves like none
  });
});

describe("season simulation", () => {
  it("runs races in order, carries only modeled state, and crowns a champion through the points engine", async () => {
    const rep = await runSimulation(snapshot({ raceCount: 6, seed: "SEASON" }));
    expect(rep.races.map((r) => r.key)).toEqual(["R1", "R2", "R3", "R4", "R5", "R6"]);
    expect(rep.mechanisms.length).toBeGreaterThan(0);
    expect(rep.leaderByRound).toHaveLength(6);
    expect(rep.driverStandings[0]!.position).toBe(1);
    const total = rep.races.reduce((s, r) => s + (r.results.find((c) => c.personId === rep.driverStandings[0]!.driverId)?.driverPoints ?? 0), 0);
    expect(rep.driverStandings[0]!.points).toBe(total);
    expect(rep.validation.ok).toBe(true);
  });

  it("is reproducible for a whole season", async () => {
    const a = await runSimulation(snapshot({ raceCount: 4, seed: "REPRO" }));
    const b = await runSimulation(snapshot({ raceCount: 4, seed: "REPRO" }));
    expect(checksum(a)).toBe(checksum(b));
  });

  it("reports progress and can be stopped between races", async () => {
    const seen: number[] = [];
    await runSimulation(snapshot({ raceCount: 3 }), { onRace: (d) => void seen.push(d) });
    expect(seen).toEqual([1, 2, 3]);
    await expect(
      runSimulation(snapshot({ raceCount: 3 }), {
        onRace: (d) => {
          if (d === 2) throw new Error("stop");
        },
      }),
    ).rejects.toThrow("stop");
  });

  it("proposes a championship-impact review when the simulated champion differs from approved canon", async () => {
    const rep = await runSimulation(snapshot({ raceCount: 3, seed: "CANON", plannedChampionId: "p20" }));
    expect(rep.driverStandings[0]!.driverId).not.toBe("p20");
    const p = rep.proposals.find((x) => x.kind === "CHAMPIONSHIP_IMPACT")!;
    expect(p).toBeDefined();
    expect(p.payload).toBeNull();
    expect(p.immediateEffects).toMatch(/None automatically/);
  });
});

describe("consequence proposals", () => {
  it("turns contact between identified drivers into a proposal that never claims intent", () => {
    const race = simulateRace(raceInput());
    race.events = [
      { seq: 0, lap: 10, type: "COLLISION", classification: "CONTACT", carKeys: ["car1", "car2"], personIds: ["p1", "p2"], description: "Contact", context: {}, effects: {}, confidence: "SIMULATED" },
    ];
    const none = deriveProposals({ year: 1955, races: [race], relationships: [], names: { p1: "A", p2: "B" }, slugs: {}, finalDriverOrder: [], plannedChampionId: null, complete: false });
    expect(none[0]!.kind).toBe("NEW_RELATIONSHIP");
    expect(none[0]!.rationale).toMatch(/does not establish intent/);
    expect(none[0]!.rationale).toMatch(/not supported by research/);
    const rel = effectiveRelationships([{ id: "r1", driverAId: "p1", driverBId: "p2", type: "RIVALRY", mutual: true, intensity: 50, respect: 50, tension: 50, startYear: 1950, endYear: null, status: "ACTIVE", decision: "APPROVED", events: [] }], 1955);
    const existing = deriveProposals({ year: 1955, races: [race], relationships: rel, names: {}, slugs: {}, finalDriverOrder: [], plannedChampionId: null, complete: false });
    expect(existing[0]!.kind).toBe("RELATIONSHIP_CHANGE");
    expect(existing[0]!.payload).toMatchObject({ relationshipId: "r1", year: 1955 });
  });

  it("ignores a single light touch", () => {
    const race = simulateRace(raceInput());
    race.events = [{ seq: 0, lap: 10, type: "CONTACT", classification: "RACING_INCIDENT", carKeys: ["car1", "car2"], personIds: ["p1", "p2"], description: "Touch", context: {}, effects: {}, confidence: "SIMULATED" }];
    race.results = [];
    expect(deriveProposals({ year: 1955, races: [race], relationships: [], names: {}, slugs: {}, finalDriverOrder: [], plannedChampionId: null, complete: false })).toEqual([]);
  });
});

describe("configuration", () => {
  it("parses participant lists", () => {
    const { rows, errors } = parseParticipants("# field\nlee-petty | petty-enterprises | 42 | plymouth\nred-byron\n|bad");
    expect(errors).toEqual(["Line 4: a driver is required."]);
    expect(rows).toEqual([
      { line: 2, driver: "lee-petty", team: "petty-enterprises", car: "42", make: "plymouth" },
      { line: 3, driver: "red-byron", team: null, car: null, make: null },
    ]);
  });

  it("requires a full custom configuration when no archive race is chosen", () => {
    const base = { type: "RACE", conditions: {} };
    expect(raceRunConfigSchema.safeParse({ ...base, raceId: "r1" }).success).toBe(true);
    const bad = raceRunConfigSchema.safeParse({ ...base });
    expect(bad.success).toBe(false);
    expect(raceRunConfigSchema.safeParse({ ...base, raceId: "r1", seed: "bad seed!" }).success).toBe(false);
    const ok = raceRunConfigSchema.parse({ ...base, raceId: "r1", conditions: { temperatureF: "", precipitation: "" } });
    expect(ok.conditions).toEqual({ temperatureF: null, precipitation: null, trackCondition: null, visibility: null, wind: null });
  });
});

describe("qualifying speeds", () => {
  const withRef = (mph: number) => raceConfig({ referenceSpeed: { mph, source: "test reference" } });

  it("reports simulated time-trial speeds in qualifying order when a reference speed is known", () => {
    const r = simulateRace(raceInput({ race: withRef(60) }));
    const q = [...r.results].filter((c) => c.qualifyingPosition != null).sort((a, b) => a.qualifyingPosition! - b.qualifyingPosition!);
    expect(q.every((c) => typeof c.qualifyingSpeedMph === "number")).toBe(true);
    for (let i = 1; i < q.length; i++) expect(q[i]!.qualifyingSpeedMph!).toBeLessThanOrEqual(q[i - 1]!.qualifyingSpeedMph!);
    // The pole runs the reference; the rest are slower.
    expect(q[0]!.qualifyingSpeedMph!).toBe(60);
    expect(q[q.length - 1]!.qualifyingSpeedMph!).toBeLessThan(60);
    expect(q[q.length - 1]!.qualifyingSpeedMph!).toBeGreaterThan(45);
    expect(r.assumptions.some((a) => /Qualifying speeds are simulated/.test(a) && /test reference/.test(a))).toBe(true);
  });

  it("changes nothing else about the race", () => {
    const strip = (r: ReturnType<typeof simulateRace>) => JSON.stringify({ ...r, assumptions: [], results: r.results.map((c) => ({ ...c, qualifyingSpeedMph: null, behindSeconds: c.finishPosition === 1 ? 0 : null })) });
    expect(strip(simulateRace(raceInput({ race: withRef(60) })))).toBe(strip(simulateRace(raceInput())));
  });

  it("shows no speeds without a reference speed, and says so", () => {
    const r = simulateRace(raceInput());
    expect(r.results.every((c) => c.qualifyingSpeedMph === null)).toBe(true);
    expect(r.assumptions.some((a) => /No reference speed/.test(a))).toBe(true);
  });

  it("shows no speeds when the field is not set by time trial", () => {
    const draw = resolveEra({ id: "e", name: "Draw", startYear: 1948, endYear: 1955, settings: { qualifyingFormat: { value: "DRAW", basis: "DOCUMENTED", note: null } } });
    const r = simulateRace(raceInput({ era: draw, race: withRef(60) }));
    expect(r.results.every((c) => c.qualifyingSpeedMph === null)).toBe(true);
  });

  it("accepts a reference speed on the race form and leaves it blank by default", () => {
    const base = { type: "RACE", raceId: "r1", conditions: {} };
    expect(raceRunConfigSchema.parse({ ...base, referenceSpeedMph: "67.958" }).referenceSpeedMph).toBe(67.958);
    expect(raceRunConfigSchema.parse({ ...base, referenceSpeedMph: "" }).referenceSpeedMph).toBeNull();
    expect(raceRunConfigSchema.safeParse({ ...base, referenceSpeedMph: "fast" }).success).toBe(false);
  });
});

describe("repeated car numbers", () => {
  it("finds numbers used by more than one car, ignoring blanks and spaces", () => {
    const list = repeatedCarNumbers([
      { carNumber: "7", driverName: "A" },
      { carNumber: " 7 ", driverName: "B" },
      { carNumber: "22", driverName: "C" },
      { carNumber: null, driverName: "D" },
      { carNumber: "", driverName: "E" },
      { carNumber: null, driverName: "F" },
    ]);
    expect(list).toEqual([{ carNumber: "7", drivers: ["A", "B"] }]);
    expect(describeRepeated(list)).toBe("#7 (A, B)");
  });

  it("still simulates both cars that share a number", () => {
    const cars = field(6).map((c, i) => ({ ...c, carNumber: i < 2 ? "7" : String(i + 10) }));
    const r = simulateRace(raceInput({ cars }));
    expect(r.results).toHaveLength(6);
    expect(r.results.filter((c) => c.carNumber === "7")).toHaveLength(2);
    expect(new Set(r.results.map((c) => c.finishPosition)).size).toBe(6);
  });
});

describe("finishing intervals", () => {
  it("prints seconds on the lead lap and laps otherwise", () => {
    expect(formatInterval({ finishPosition: 1, behindLaps: 0, behindSeconds: 0 })).toBe("—");
    expect(formatInterval({ finishPosition: 2, behindLaps: 0, behindSeconds: 0.035 })).toBe("-.035");
    expect(formatInterval({ finishPosition: 3, behindLaps: 0, behindSeconds: 1.2 })).toBe("-1.200");
    expect(formatInterval({ finishPosition: 2, behindLaps: 0, behindSeconds: 0.0002 })).toBe("-.001");
    expect(formatInterval({ finishPosition: 4, behindLaps: 0, behindSeconds: 12.3456 })).toBe("-12.346");
    expect(formatInterval({ finishPosition: 5, behindLaps: 1, behindSeconds: null })).toBe("-1 lap");
    expect(formatInterval({ finishPosition: 6, behindLaps: 3, behindSeconds: null })).toBe("-3 laps");
    expect(formatInterval({ finishPosition: 7, behindLaps: 0, behindSeconds: null })).toBe("Lead lap");
    expect(formatInterval({ finishPosition: null, behindLaps: null, behindSeconds: null })).toBe("");
  });

  it("gives every finisher a gap that never shrinks down the order", () => {
    const r = simulateRace(raceInput({ race: raceConfig({ lengthMiles: 0.5, referenceSpeed: { mph: 60, source: "test" } }) }));
    const fin = r.results.filter((c) => c.finishPosition != null);
    expect(fin[0]!.behindLaps).toBe(0);
    expect(fin[0]!.behindSeconds).toBe(0);
    for (let i = 1; i < fin.length; i++) {
      const a = fin[i - 1]!;
      const b = fin[i]!;
      expect(b.behindLaps!).toBeGreaterThanOrEqual(a.behindLaps!);
      expect(b.behindLaps).toBe(fin[0]!.lapsCompleted! - b.lapsCompleted!);
      if (b.behindLaps === 0 && a.behindLaps === 0 && b.behindSeconds != null && a.behindSeconds != null) expect(b.behindSeconds).toBeGreaterThanOrEqual(a.behindSeconds);
      if (b.behindLaps! > 0) expect(b.behindSeconds).toBeNull();
    }
    expect(fin.some((c) => c.behindLaps === 0 && (c.behindSeconds ?? 0) > 0)).toBe(true);
    expect(r.assumptions.some((a) => /ordinary lap of 30\.000 s/.test(a))).toBe(true);
  });

  it("uses an estimated lap for lead-lap seconds and changes nothing else", () => {
    const est = simulateRace(raceInput({ race: raceConfig({ estimatedLap: { seconds: 40, basis: "1 miles, at 90 mph" } }) }));
    const plain = simulateRace(raceInput());
    const lead = est.results.filter((c) => c.behindLaps === 0);
    expect(lead.length).toBeGreaterThan(1);
    for (const c of lead.slice(1)) expect(formatInterval(c)).toMatch(/^-\d*\.\d{3}$/);
    expect(est.assumptions.some((a) => /estimated lap of 40\.0 s/.test(a) && /Not a historical/.test(a))).toBe(true);
    expect(est.results.every((c) => c.qualifyingSpeedMph === null)).toBe(true);
    const strip = (r: typeof est) => JSON.stringify({ ...r, assumptions: [], results: r.results.map((c) => ({ ...c, behindSeconds: null })) });
    expect(strip(est)).toBe(strip(plain));
  });

  it("estimates faster laps on longer, paved and later tracks", () => {
    const mph = (lengthMiles: number, surface: "DIRT" | "PAVED", year: number, roadCourse = false) => estimatedSpeedMph({ lengthMiles, surface, year, roadCourse });
    expect(mph(1, "DIRT", 1949)).toBe(82);
    expect(mph(2.5, "PAVED", 1970)).toBe(190);
    expect(mph(0.5, "PAVED", 1970)).toBeGreaterThan(mph(0.5, "DIRT", 1970));
    expect(mph(1.5, "PAVED", 1985)).toBeGreaterThan(mph(1.5, "PAVED", 1965));
    expect(mph(2.6, "PAVED", 1970, true)).toBeLessThan(mph(2.6, "PAVED", 1970));
  });

  it("leaves lead-lap seconds blank without a lap time, and says so", () => {
    const r = simulateRace(raceInput());
    expect(r.results.filter((c) => c.finishPosition !== 1).every((c) => c.behindSeconds === null)).toBe(true);
    expect(r.assumptions.some((a) => /No lap time for this track/.test(a))).toBe(true);
  });
});

describe("caution rows for the archive", () => {
  it("clip cautions at the finish so the itemised laps add up to the race's caution laps", () => {
    for (let i = 0; i < 200; i++) {
      const r = simulateRace(raceInput({ seed: `CR${i}`, cars: field(30) }));
      const rows = cautionRows(r.events, r.actualLaps);
      expect(rows.length).toBe(r.cautions);
      expect(rows.reduce((n, c) => n + (c.laps ?? 0), 0), `seed CR${i}`).toBe(r.cautionLaps);
      for (const c of rows) if (c.greenLap != null) expect(c.greenLap).toBeLessThanOrEqual(r.actualLaps);
    }
  });

  it("gives a caution on the final lap no laps and no green flag", () => {
    const ev = (lap: number, laps: number) => ({ seq: lap, lap, type: "CAUTION", classification: "CAUTION" as const, carKeys: [], personIds: [], description: "", context: { reason: "spin" }, effects: { laps }, confidence: "SIMULATED" as const });
    const rows = cautionRows([ev(189, 4), ev(200, 3)], 200);
    expect(rows.map((c) => [c.laps, c.greenLap])).toEqual([[4, 193], [0, null]]);
  });
});

describe("ratings by series", () => {
  const r = (seriesId: string, attribute: string, value: number, seasonFrom = 1984) => ({ seriesId, attribute, value, seasonFrom, seasonTo: null, basis: "ESTIMATED" as const });
  const cup = { id: "cup", premier: true };
  const gn = { id: "gn", premier: false };
  it("uses a series' own rating there, and the general one everywhere else", () => {
    const rows = [r("", "rawSpeed", 60), r("gn", "rawSpeed", 80), r("", "consistency", 55)];
    expect(ratingsForSeries(rows, 1986, gn).ratings).toMatchObject({ rawSpeed: { value: 80 }, consistency: { value: 55 } });
    expect(ratingsForSeries(rows, 1986, cup)).toMatchObject({ fromFeeder: false, ratings: { rawSpeed: { value: 60 } } });
  });
  it("works out a Cup speed for a driver rated only in the feeder series, from no later season", () => {
    const rows = [r("gn", "rawSpeed", 80, 1986)];
    expect(ratingsForSeries(rows, 1986, cup)).toMatchObject({ fromFeeder: true, ratings: { rawSpeed: { value: feederValue(80), basis: "ESTIMATED" } } });
    expect(feederValue(80)).toBeLessThan(80);
    expect(ratingsForSeries(rows, 1985, cup)).toEqual({ ratings: {}, fromFeeder: false });
  });
});
