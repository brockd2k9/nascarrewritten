import { describe, expect, it } from "vitest";
import { deriveProposals } from "./consequences";
import { field, raceConfig, snapshot } from "./fixtures";
import { simulateRace } from "./race";
import { effectiveRelationships, storylineRivalries, type SnapStoryline } from "./relationships";
import { runSimulation } from "./run";
import { MODEL_VERSION } from "./types";

const story = (over: Partial<SnapStoryline> = {}): SnapStoryline => ({ id: "s1", title: "The Driver 1–Driver 2 rivalry", kind: "RIVALRY", startYear: 1950, endYear: null, personIds: ["p1", "p2"], ...over });
const names = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`p${i + 1}`, `Driver ${i + 1}`]));
const args = { year: 1955, names, slugs: {}, finalDriverOrder: [] as string[], plannedChampionId: null, complete: false };

describe("storylines in the simulator", () => {
  it("races the drivers of an approved rivalry storyline as rivals, unless a relationship record covers them", () => {
    const rel = storylineRivalries([story()], [], 1955);
    expect(rel).toHaveLength(2);
    expect(rel[0]).toMatchObject({ id: "storyline:s1", type: "RIVALRY", fromId: "p1", toId: "p2", intensity: null, tension: null, respect: null, storylineId: "s1" });
    expect(rel[1]).toMatchObject({ fromId: "p2", toId: "p1" });
    // Three drivers: every pair.
    expect(storylineRivalries([story({ personIds: ["p1", "p2", "p3"] })], [], 1955)).toHaveLength(6);
    // A record in force wins.
    const recorded = effectiveRelationships([{ id: "r1", driverAId: "p1", driverBId: "p2", type: "RESPECTFUL_RIVALRY", mutual: true, intensity: 70, respect: 80, tension: 20, startYear: 1950, endYear: null, status: "ACTIVE", decision: "APPROVED", storylineId: "s1", events: [] }], 1955);
    expect(recorded[0]!.storylineId).toBe("s1");
    expect(storylineRivalries([story()], recorded, 1955)).toEqual([]);
    // Not a rivalry, or not in force this season: nothing.
    expect(storylineRivalries([story({ kind: "STORYLINE" })], [], 1955)).toEqual([]);
    expect(storylineRivalries([story({ startYear: 1956 })], [], 1955)).toEqual([]);
    expect(storylineRivalries([story({ endYear: 1954 })], [], 1955)).toEqual([]);
  });

  it("proposes recording the rivalry, with tension raised, when the storyline's drivers make contact", () => {
    const race = simulateRace({ seed: "S", modelVersion: MODEL_VERSION, race: raceConfig(), era: snapshot().era, cars: field(10), relationships: [] });
    race.events = [{ seq: 0, lap: 10, type: "COLLISION", classification: "CONTACT", carKeys: ["car1", "car2"], personIds: ["p1", "p2"], description: "Contact", context: {}, effects: {}, confidence: "SIMULATED" }];
    const out = deriveProposals({ ...args, races: [race], relationships: storylineRivalries([story()], [], 1955), storylines: [story()] });
    const rec = out.find((p) => p.kind === "NEW_RELATIONSHIP")!;
    expect(rec.payload).toMatchObject({ type: "RIVALRY", driverAId: "p1", driverBId: "p2", storylineId: "s1", intensity: null, respect: null });
    expect(rec.rationale).toMatch(/does not establish intent/);
    expect(out.some((p) => p.kind === "RELATIONSHIP_CHANGE")).toBe(false);
  });

  it("proposes a beat with the run's facts for the storyline's drivers", () => {
    const race = simulateRace({ seed: "S", modelVersion: MODEL_VERSION, race: raceConfig(), era: snapshot().era, cars: field(10), relationships: [] });
    race.events = [];
    const [a, b] = race.results;
    const s = story({ personIds: [a!.personId!, b!.personId!] });
    const beat = deriveProposals({ ...args, races: [race], relationships: [], storylines: [s], archiveRaceIds: { [race.key]: "race-1" } }).find((p) => p.kind === "STORYLINE_BEAT")!;
    expect(beat.title).toBe(`The Driver 1–Driver 2 rivalry: ${race.name}, 1955 (simulated)`);
    expect(beat.payload).toMatchObject({ storylineId: "s1", year: 1955, raceId: "race-1" });
    expect(beat.whatHappened).toContain(`${a!.driverName}: started`);
    expect(beat.whatHappened).toContain("finished 1st");
    expect(beat.whatHappened).toContain(`${a!.driverName} finished ahead of`);
    expect(beat.whatHappened).not.toMatch(/\b(he|his|him|she|her)\b|angry|revenge|deliberate/i);
    // Nothing for drivers who were not there, and nothing when neither was in the top five nor in contact.
    expect(deriveProposals({ ...args, races: [race], relationships: [], storylines: [story({ personIds: ["nobody"] })] }).some((p) => p.kind === "STORYLINE_BEAT")).toBe(false);
    const back = race.results.slice(-2).map((c) => c.personId!);
    expect(deriveProposals({ ...args, races: [race], relationships: [], storylines: [story({ personIds: back })] }).some((p) => p.kind === "STORYLINE_BEAT")).toBe(false);
  });

  it("in a season run, proposes one season beat per storyline and races its drivers as rivals", async () => {
    const snap = { ...snapshot({ raceCount: 3, cars: field(12) }), storylines: [story()] };
    snap.relationships = storylineRivalries(snap.storylines, [], snap.year);
    const rep = await runSimulation(snap);
    const beats = rep.proposals.filter((p) => p.kind === "STORYLINE_BEAT");
    expect(beats).toHaveLength(1);
    expect(beats[0]!.title).toBe("The Driver 1–Driver 2 rivalry: the 1955 season (simulated)");
    expect(beats[0]!.payload).toMatchObject({ raceId: null });
    expect(beats[0]!.whatHappened).toMatch(/Driver 1: 3 starts, \d+ wins?, \d+ top-five finish/);
    expect(beats[0]!.whatHappened).toMatch(/in the final standings/);
  });
});
