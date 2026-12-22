import { describe, expect, it } from "vitest";
import { resolveEra } from "./era";
import { field, raceConfig, snapshot } from "./fixtures";
import { fatalAccidentChance, simulateRace } from "./race";
import { runSimulation } from "./run";
import { MODEL_VERSION } from "./types";
import { nextMeasure, safetyFactor, SAFETY_MEASURES } from "./safety";
import { deriveProposals } from "./consequences";
import { retirementChance } from "./silly-season";

const harsh = { ...resolveEra(null), crashSeverity: 100 };

describe("fatal accidents", () => {
  it("are rarer in later eras and likelier at faster tracks and in harsher eras", () => {
    const by = (y: number) => fatalAccidentChance(y, 50, 1);
    expect(by(1951)).toBeGreaterThan(by(1965));
    expect(by(1965)).toBeGreaterThan(by(1975));
    expect(by(1975)).toBeGreaterThan(by(1985));
    expect(by(1985)).toBeGreaterThan(by(1995));
    expect(by(1995)).toBeGreaterThan(by(2005));
    expect(fatalAccidentChance(1960, 50, 2.5)).toBeGreaterThan(fatalAccidentChance(1960, 50, 0.5));
    expect(fatalAccidentChance(1960, 100, 1)).toBeGreaterThan(fatalAccidentChance(1960, 50, 1));
    // Never common: even the worst case, with no safety measures, is about one crash in eight.
    expect(fatalAccidentChance(1949, 100, 2.5)).toBeLessThan(0.15);
    // Adopted safety measures lower it in proportion.
    expect(fatalAccidentChance(1955, 50, 1, 0.5)).toBeCloseTo(fatalAccidentChance(1955, 50, 1) / 2, 10);
    // With every measure adopted, the modern rate is a small fraction of the 1950s rate with none.
    const all = SAFETY_MEASURES.reduce((f, m) => f * m.factor, 1);
    expect(fatalAccidentChance(2005, 50, 1, all) / fatalAccidentChance(1952, 50, 1)).toBeLessThan(0.02);
  });

  it("happen rarely, only to a driver who crashed out, and never imply intent", () => {
    let races = 0;
    let deaths = 0;
    for (let i = 0; i < 300; i++) {
      const r = simulateRace({ seed: `F${i}`, modelVersion: MODEL_VERSION, race: raceConfig({ year: 1952 }), era: resolveEra(null), cars: field(25), relationships: [] });
      races++;
      for (const ev of r.events.filter((e) => e.type === "FATALITY")) {
        deaths++;
        const c = r.results.find((x) => x.key === ev.carKeys[0])!;
        expect(c.fatal).toBe(true);
        expect(c.outcome).toBe("DNF");
        expect(c.statusCategory).toBe("ACCIDENT");
        expect(c.status).toBe("Fatal accident");
        // The crash that caused it is on the same lap, just before.
        expect(r.events.some((e) => e.seq < ev.seq && e.lap === ev.lap && (e.type === "ACCIDENT" || e.type === "COLLISION") && e.carKeys.includes(c.key))).toBe(true);
        expect(ev.description).not.toMatch(/deliberate|intentional|on purpose|retaliat/i);
      }
      for (const c of r.results.filter((x) => x.fatal)) expect(r.events.some((e) => e.type === "FATALITY" && e.carKeys[0] === c.key)).toBe(true);
    }
    // About one race in sixty in the 1950s: well under one in ten, but not never.
    expect(deaths / races).toBeLessThan(0.1);
    expect(deaths).toBeGreaterThan(0);
  });

  it("in a season, the driver's car does not start the later races", async () => {
    let found = false;
    for (let i = 0; i < 80 && !found; i++) {
      const snap = { ...snapshot({ raceCount: 4, race: { year: 1950, lengthMiles: 2.5 }, cars: field(24), seed: `SEASON-F${i}` }), year: 1950, era: harsh };
      const rep = await runSimulation(snap);
      const at = rep.races.findIndex((r) => r.results.some((c) => c.fatal));
      if (at < 0 || at === rep.races.length - 1) continue;
      found = true;
      const victim = rep.races[at]!.results.find((c) => c.fatal)!;
      for (const later of rep.races.slice(at + 1)) {
        expect(later.results.some((c) => c.personId === victim.personId)).toBe(false);
        expect(later.absent?.map((x) => x.personId)).toContain(victim.personId);
      }
      expect(rep.assumptions.some((a) => a.includes(victim.driverName) && a.includes("did not start"))).toBe(true);
    }
    expect(found).toBe(true);
  });
});

describe("safety measures", () => {
  it("come in the order the technology allows, once each, and multiply", () => {
    expect(nextMeasure([], 1950)?.key).toBe("roll-bars");
    expect(nextMeasure(["roll-bars"], 1950)?.key).toBe("seat-belts");
    expect(nextMeasure(["roll-bars", "seat-belts"], 1950)).toBeNull(); // helmets: 1951
    expect(nextMeasure(SAFETY_MEASURES.slice(0, 12).map((m) => m.key), 1999)).toBeNull(); // head-and-neck: 2000
    const adopted = [{ key: "roll-bars", name: "Roll bars required", year: 1952, factor: 0.78 }, { key: "seat-belts", name: "Seat belts required", year: 1954, factor: 0.8 }];
    expect(safetyFactor(adopted, 1951)).toBe(1);
    expect(safetyFactor(adopted, 1953)).toBe(0.78);
    expect(safetyFactor(adopted, 1960)).toBeCloseTo(0.624, 10);
    for (let i = 1; i < SAFETY_MEASURES.length; i++) expect(SAFETY_MEASURES[i]!.earliest).toBeGreaterThanOrEqual(SAFETY_MEASURES[i - 1]!.earliest);
  });

  it("a fatal accident proposes the next measure, from the next season, and never one adopted or pending", () => {
    let r = null as ReturnType<typeof simulateRace> | null;
    for (let i = 0; i < 400 && !r?.events.some((e) => e.type === "FATALITY"); i++) r = simulateRace({ seed: `S${i}`, modelVersion: MODEL_VERSION, race: raceConfig({ year: 1952 }), era: harsh, cars: field(25), relationships: [] });
    const args = { year: 1952, races: [r!], relationships: [], names: {}, slugs: {}, finalDriverOrder: [], plannedChampionId: null, complete: false };
    const [p] = deriveProposals({ ...args, safety: { adopted: [{ key: "roll-bars", name: "Roll bars required", year: 1951, factor: 0.78 }], pending: ["seat-belts"] } }).filter((x) => x.kind === "SAFETY_MEASURE");
    expect(p).toBeDefined();
    expect(p!.payload).toMatchObject({ key: "helmets", year: 1953, factor: 0.85 });
    expect(p!.seasonYear).toBe(1953);
    expect(p!.title).toMatch(/^Hard-shell helmets required from 1953 \(after the death of /);
    expect(`${p!.whatHappened} ${p!.rationale}`).not.toMatch(/deliberate|intentional|fault|blame/i);
    // Everything the technology allows is taken: nothing to propose.
    expect(deriveProposals({ ...args, safety: { adopted: [], pending: ["roll-bars", "seat-belts", "helmets", "guardrails"] } }).filter((x) => x.kind === "SAFETY_MEASURE")).toEqual([]);
  });
});

describe("retirement", () => {
  const form = (starts: number, wins: number, score: number) => ({ starts, wins, score });
  it("is likelier with age and a fading season, never for the young, and never certain", () => {
    expect(retirementChance({ age: 30, seasons: 10, universe: form(20, 0, 200) })).toBe(0);
    expect(retirementChance({ age: 52, seasons: 10, universe: form(20, 0, 900) })).toBeGreaterThan(retirementChance({ age: 42, seasons: 10, universe: form(20, 0, 900) }));
    expect(retirementChance({ age: 46, seasons: 10, universe: form(20, 0, 300) })).toBeGreaterThan(retirementChance({ age: 46, seasons: 10, universe: form(20, 0, 1500) }));
    expect(retirementChance({ age: 46, seasons: 10, universe: form(20, 2, 900) })).toBeLessThan(retirementChance({ age: 46, seasons: 10, universe: form(20, 0, 900) }));
    expect(retirementChance({ age: null, seasons: 3, universe: form(20, 0, 300) })).toBe(0);
    expect(retirementChance({ age: null, seasons: 14, universe: form(20, 0, 300) })).toBeGreaterThan(0);
    expect(retirementChance({ age: 70, seasons: 30, universe: form(20, 0, 0) })).toBeLessThanOrEqual(0.8);
  });
});
