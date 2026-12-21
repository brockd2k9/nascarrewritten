import type { ResolvedRating } from "./attributes";
import { resolveEra, type EraRow } from "./era";
import type { SimulationSnapshot } from "./run";
import { MODEL_VERSION, type SimCar, type SimRaceConfig } from "./types";
import { NASCAR_REWRITTEN_POINTS } from "@/stats/presets";

/** Test and calibration fixtures (fictional drivers; never archive data). */

export const rated = (o: Record<string, number>): Record<string, ResolvedRating> =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v, basis: "ESTIMATED" as const, seasonFrom: 1950 }]));

export function car(i: number, driver: Record<string, number> = {}, team: Record<string, number> = {}, make: Record<string, number> = {}): SimCar {
  return {
    key: `car${i}`,
    personId: `p${i}`,
    driverName: `Driver ${i}`,
    teamId: `t${i}`,
    teamName: `Team ${i}`,
    carNumber: String(i),
    manufacturerId: "m1",
    manufacturerName: "Make",
    driver: rated(driver),
    team: rated(team),
    make: rated(make),
  };
}

export function raceConfig(over: Partial<SimRaceConfig> = {}, index = 0): SimRaceConfig {
  return {
    key: `R${index + 1}`,
    index,
    name: `Test 200 #${index + 1}`,
    year: 1955,
    round: index + 1,
    trackName: "Test Speedway",
    layoutName: "Half-mile",
    surface: "DIRT",
    lengthMiles: 0.5,
    track: rated({ passingDifficulty: 50, roughness: 50, mechanicalStress: 50, weatherSensitivity: 50, width: 50 }),
    scheduledLaps: 200,
    maxStarters: null,
    conditions: { temperatureF: 75, precipitation: "NONE", trackCondition: "DRY", visibility: "GOOD", wind: "CALM" },
    archiveRaceId: null,
    ...over,
  };
}

/** A field whose speed falls from car 1 to car n. */
export function field(n: number): SimCar[] {
  return Array.from({ length: n }, (_, i) => car(i + 1, { rawSpeed: 85 - Math.round((i * 60) / Math.max(1, n - 1)), consistency: 60, qualifying: 60 }, { equipment: 80 - Math.round((i * 50) / Math.max(1, n - 1)), reliability: 60 }));
}

export const NO_ERA: EraRow | null = null;

export function snapshot(over: Partial<SimulationSnapshot> & { cars?: SimCar[]; raceCount?: number; race?: Partial<SimRaceConfig> } = {}): SimulationSnapshot {
  const cars = over.cars ?? field(20);
  const count = over.raceCount ?? 1;
  const people: SimulationSnapshot["people"] = {};
  for (const c of cars) if (c.personId) people[c.personId] = { name: c.driverName, slug: c.personId };
  const { cars: _c, raceCount: _r, race, ...rest } = over;
  return {
    type: count > 1 ? "SEASON" : "RACE",
    year: 1955,
    seed: "TEST-SEED",
    modelVersion: MODEL_VERSION,
    era: resolveEra(NO_ERA),
    points: { driver: NASCAR_REWRITTEN_POINTS, owner: NASCAR_REWRITTEN_POINTS, systemName: "NASCAR Rewritten" },
    races: Array.from({ length: count }, (_, i) => ({ config: raceConfig(race, i), cars })),
    relationships: [],
    plannedChampionId: null,
    people,
    universeDate: "1992-02-01",
    ...rest,
  };
}
