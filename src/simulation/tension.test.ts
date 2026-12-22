import { describe, expect, it } from "vitest";
import { incidentTension, MAX_TENSION_BUMP } from "./consequences";
import type { RaceSimResult } from "./types";

const race = { name: "Test 200", actualLaps: 200, scheduledLaps: 200 } as RaceSimResult;
const ev = (type: string, lap: number, position: number | null, effects: Record<string, unknown>) => ({
  race, seq: 1, lap, type, description: "", context: position == null ? {} : { position }, effects,
});

describe("starting tension from what happened", () => {
  it("scores a touch lower than a spin, and a spin lower than a crash", () => {
    const touch = incidentTension(ev("CONTACT", 50, 20, { timeLostLaps: 0.03 })).points;
    const spin = incidentTension(ev("CONTACT_SPIN", 50, 20, { spun: "e1", timeLostLaps: 0.5 })).points;
    const crash = incidentTension(ev("COLLISION", 50, 20, { retired: ["e1"] })).points;
    const both = incidentTension(ev("COLLISION", 50, 20, { retired: ["e1", "e2"] })).points;
    expect([touch, spin, crash, both]).toEqual([1, 5, 8, 12]);
  });

  it("weighs where they were racing and how late it was", () => {
    const back = incidentTension(ev("COLLISION", 50, 25, { retired: ["e1"] })).points;
    const lead = incidentTension(ev("COLLISION", 50, 1, { retired: ["e1"] })).points;
    const leadLate = incidentTension(ev("COLLISION", 190, 1, { retired: ["e1"] }));
    expect(back).toBe(8);
    expect(lead).toBe(12);
    expect(leadLate.points).toBe(14);
    expect(leadLate.why).toBe("+14: Test 200, lap 190: one car out, racing for the lead, late in the race");
  });

  it("caps a season's bump", () => {
    expect(MAX_TENSION_BUMP).toBe(30);
  });
});
