import { describe, expect, it } from "vitest";
import { formStorylines, type FormInput, type FormRace } from "./storyline-form";

const race = (id: string, order: string[], events: FormRace["events"] = [], led: Record<string, number> = {}): FormRace => ({
  id,
  name: `Race ${id}`,
  where: `at Track ${id}`,
  dateText: "June 19, 1949",
  results: order.map((p, i) => ({ personId: p, name: `Driver ${p}`, finish: i + 1, lapsLed: led[p] ?? 0 })),
  events,
});
const input = (over: Partial<FormInput> = {}): FormInput => ({
  year: 1949,
  seasonComplete: false,
  season: true,
  races: [race("r1", ["a", "b", "c"])],
  seasonRaces: 8,
  firstWins: {},
  earlierStarts: {},
  standings: [],
  earlierChampions: [],
  knownRivals: [],
  raceDocs: { r1: "doc-r1" },
  seasonDoc: "doc-season",
  ...over,
});
const keys = (f: FormInput) => formStorylines(f).map((s) => s.autoKey);

describe("storylines formed by a simulation", () => {
  it("opens a career thread at a first career win, with the race as its first beat", () => {
    // The archive's first season: a single first win is not a thread.
    expect(keys(input({ firstWins: { a: "r1" } }))).toEqual([]);
    const [s] = formStorylines(input({ firstWins: { a: "r1" }, earlierStarts: { a: 12 } }));
    expect(s!.summary).toContain("after 12 starts in earlier seasons");
    const twice = input({ firstWins: { a: "r1" }, races: [race("r1", ["a", "b"]), race("r2", ["a", "c"])] });
    expect(formStorylines(twice)[0]!.summary).toContain("and won 2 races in 1949");
    expect(s).toMatchObject({ autoKey: "breakthrough:a", kind: "STORYLINE", title: "Driver a's Breakthrough", startYear: 1949, endYear: null, people: [{ personId: "a", role: "driver" }], raceIds: ["r1"] });
    expect(s!.beat).toEqual({ title: "First premier-series win: Race r1", description: "Won at Track r1 on June 19, 1949, ahead of Driver b.", raceId: "r1", documentId: "doc-r1" });
  });

  it("forms the champion's thread for a first title, and a title fight when it was close", () => {
    const standings = [
      { personId: "a", name: "Driver a", position: 1, points: 500, wins: 2 },
      { personId: "b", name: "Driver b", position: 2, points: 490, wins: 1 },
    ];
    expect(keys(input({ seasonComplete: true, standings }))).toEqual(["champion:a", "titlefight:1949"]);
    const fight = formStorylines(input({ seasonComplete: true, standings })).find((s) => s.autoKey === "titlefight:1949")!;
    expect(fight.summary).toBe("Driver a won the 1949 championship by 10 points over Driver b.");
    expect(fight.endYear).toBe(1949);
    // A repeat champion, a comfortable margin, or an unfinished season: neither.
    expect(keys(input({ seasonComplete: true, standings: [standings[0]!, { ...standings[1]!, points: 300 }], earlierChampions: ["a"] }))).toEqual([]);
    expect(keys(input({ standings }))).toEqual([]);
  });

  it("marks a dominant season", () => {
    const standings = [{ personId: "a", name: "Driver a", position: 1, points: 900, wins: 4 }, { personId: "b", name: "Driver b", position: 2, points: 500, wins: 1 }];
    expect(keys(input({ seasonComplete: true, standings, earlierChampions: ["a"] }))).toEqual(["dominance:a:1949"]);
    expect(keys(input({ seasonComplete: true, standings: [{ ...standings[0]!, wins: 3 }, standings[1]!], earlierChampions: ["a"] }))).toEqual([]);
  });

  it("forms an on-track rivalry from repeated contact or battles for the win, and never one already on record", () => {
    const hit = (lap: number) => ({ type: "COLLISION", lap, personIds: ["b", "a"], position: 4 });
    const contact = input({ races: [race("r1", ["a", "b"], [hit(10)]), race("r2", ["c", "a", "b"], [hit(50)])] });
    const [r] = formStorylines(contact);
    expect(r).toMatchObject({ autoKey: "rivalry:a|b", kind: "RIVALRY", title: "Driver a vs. Driver b", raceIds: ["r1", "r2"] });
    expect(r!.summary).toMatch(/made contact 2 times in 1949.*nothing about the drivers' personal relationship is implied/);
    expect(r!.beat.description).toContain("a simulated racing incident");
    expect(keys({ ...contact, knownRivals: ["a|b"] })).toEqual([]);
    // One touch in a season is not a rivalry; three 1–2 finishes, both leading laps, are.
    expect(keys(input({ races: [race("r1", ["a", "b"], [hit(10)])] }))).toEqual([]);
    const duel = (id: string) => race(id, ["a", "b"], [], { a: 10, b: 5 });
    expect(keys(input({ races: [duel("r1"), duel("r2"), duel("r3")] }))).toEqual(["rivalry:a|b"]);
    // A single race: a collision between two drivers running in the top five.
    expect(keys(input({ season: false, races: [race("r1", ["a", "b"], [hit(10)])] }))).toEqual(["rivalry:a|b"]);
    expect(keys(input({ season: false, races: [race("r1", ["a", "b"], [{ ...hit(10), position: 12 }])] }))).toEqual([]);
  });

  it("never writes feelings or intent", () => {
    const hit = (lap: number) => ({ type: "COLLISION", lap, personIds: ["a", "b"], position: 2 });
    const all = formStorylines(input({ seasonComplete: true, firstWins: { a: "r1" }, earlierStarts: { a: 9 }, races: [race("r1", ["a", "b"], [hit(1), hit(2)])], standings: [{ personId: "a", name: "Driver a", position: 1, points: 10, wins: 4 }, { personId: "b", name: "Driver b", position: 2, points: 10, wins: 0 }] }));
    const text = all.map((s) => [s.title, s.summary, s.beat.title, s.beat.description].join(" ")).join(" ");
    expect(text).not.toMatch(/\b(he|his|him|she|her)\b|angry|hate|revenge|deliberate|intentional|feud/i);
    expect(all.find((s) => s.autoKey === "titlefight:1949")!.summary).toContain("on the tie-break");
  });
});

describe("storylines of the Grand National series", () => {
  it("are threads of their own, named for the series", () => {
    const f = input({ firstWins: { a: "r1" }, earlierStarts: { a: 12 }, seasonComplete: true, standings: [{ personId: "a", name: "Driver a", position: 1, points: 500, wins: 1 }, { personId: "b", name: "Driver b", position: 2, points: 300, wins: 0 }] });
    const own = formStorylines({ ...f, series: "grand-national" });
    expect(own.length).toBeGreaterThan(1);
    expect(own.map((s) => s.autoKey).filter((k) => keys(f).includes(k))).toEqual([]);
    expect(own.every((s) => /Grand National/.test(s.title + s.summary) && !/premier/.test(s.summary))).toBe(true);
  });
});
