import { describe, expect, it } from "vitest";
import { resolveEra } from "./era";
import { field, raceConfig, snapshot } from "./fixtures";
import { fatalAccidentChance, simulateRace } from "./race";
import { runSimulation } from "./run";
import { MODEL_VERSION } from "./types";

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
    // Never common: even the worst case is a few in a hundred crashes.
    expect(fatalAccidentChance(1949, 100, 2.5)).toBeLessThan(0.05);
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
