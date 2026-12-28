import { describe, expect, it } from "vitest";
import { jsonWithoutSimulationWording, SIMULATION_WORDING, withoutSimulationWording } from "./public-wording";

describe("withoutSimulationWording", () => {
  it.each([
    ["Dale Earnhardt vs. Geoff Bodine: the 1987 season (simulated)", "Dale Earnhardt vs. Geoff Bodine: the 1987 season"],
    ["Bill Elliott's Breakthrough: Daytona 500, 1987 (simulated).", "Bill Elliott's Breakthrough: Daytona 500, 1987."],
    ["Contact between them (simulated racing incidents):", "Contact between them:"],
    ["Contact between them (simulated racing incidents):. Daytona 500, lap 15: touched.", "Contact between them: Daytona 500, lap 15: touched."],
    ["Lap 40: contact (a simulated racing incident).", "Lap 40: contact."],
    ["Rain (simulated)", "Rain"],
    ["Race stopped by rain after 200 of 400 laps (simulated).", "Race stopped by rain after 200 of 400 laps."],
    ["Finished first and second in 3 simulated races: A; B.", "Finished first and second in 3 races: A; B."],
    ["Simulated incident(s), 1987", "Incident(s), 1987"],
    ["The simulated season ends with Petty first.", "The season ends with Petty first."],
    ["Daytona 500, 1987 (race simulation)", "Daytona 500, 1987"],
  ])("%s", (input, out) => {
    expect(withoutSimulationWording(input)).toBe(out);
    expect(SIMULATION_WORDING.test(withoutSimulationWording(input))).toBe(false);
  });
  it("leaves other text alone, Sims and Simko included", () => {
    for (const s of ["Harry Sims drove the No. 5.", "Simko Racing", "Line one\nLine two"]) expect(withoutSimulationWording(s)).toBe(s);
    expect(withoutSimulationWording(null)).toBeNull();
  });
  it("cleans every string in article sections", () => {
    expect(jsonWithoutSimulationWording({ body: "A (simulated).", list: ["the simulated season"], n: 3 })).toEqual({ body: "A.", list: ["the season"], n: 3 });
  });
});
