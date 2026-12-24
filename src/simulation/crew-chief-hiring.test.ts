import { describe, expect, it } from "vitest";
import { planHiring, type HiringInput, type HiringTeamSeason } from "./crew-chief-hiring";

const run = (over: Partial<HiringTeamSeason> = {}): HiringTeamSeason => ({ cars: 1, share: 1, starts: 30, top5: 6, wins: 0, form: 50, ...over });
const seasons = (from: number, to: number, over: Partial<HiringTeamSeason> = {}) => new Map(Array.from({ length: to - from + 1 }, (_, i) => [from + i, run(over)] as const));
const input = (over: Partial<HiringInput>): HiringInput => ({ seed: "S", from: 1960, through: 1969, teams: new Map(), closedAfter: new Map(), chiefs: [], jobs: [], refused: new Set(), waiting: new Set(), ...over });
const chief = (id: string, from = 1950, died: number | null = null) => ({ id, from, died });
const many = (over: Partial<HiringInput>, n = 60) => Array.from({ length: n }, (_, k) => planHiring(input({ ...over, seed: `S${k}` })));

describe("crew chief hiring", () => {
  it("is the same for the same seed, and nobody's team is set beforehand", () => {
    const over = { teams: new Map(["a", "b", "c", "d"].map((t) => [t, seasons(1960, 1969)])), chiefs: ["p", "q"].map((c) => chief(c, 1960)) };
    expect(planHiring(input(over))).toEqual(planHiring(input(over)));
    expect(new Set(many(over).map((p) => p.find((j) => j.personId === "p")!.teamId)).size).toBe(4);
  });

  it("never gives a person two teams at once, a team more crew chiefs than cars, or a job before he is around", () => {
    const teams = new Map([["a", seasons(1960, 1969, { form: 25 })], ["b", seasons(1962, 1966, { cars: 2, form: 35 })], ["c", seasons(1960, 1969)]]);
    const chiefs = [chief("p"), chief("q", 1964), chief("r"), chief("s"), chief("t", 1955, 1965), chief("u")];
    const jobs = [{ personId: "p", teamId: "c", startYear: 1963, endYear: 1965 }];
    for (const plan of many({ teams, chiefs, jobs })) {
      for (let y = 1960; y <= 1969; y++) {
        const now = [...jobs, ...plan].filter((j) => j.startYear <= y && (j.endYear ?? 9999) >= y);
        expect(new Set(now.map((j) => j.personId)).size).toBe(now.length);
        for (const [t, s] of teams) expect(now.filter((j) => j.teamId === t).length).toBeLessThanOrEqual(s.get(y)?.cars ?? 0);
      }
      for (const j of plan) {
        expect(j.endYear ?? 9999).toBeGreaterThanOrEqual(j.startYear);
        if (j.personId === "q") expect(j.startYear).toBeGreaterThanOrEqual(1964);
        if (j.personId === "t") expect(j.endYear ?? 9999).toBeLessThanOrEqual(1965);
      }
    }
  });

  it("poor seasons cost jobs, good ones keep them, and teams that did well choose first", () => {
    const stays = (form: number) => many({ teams: new Map([["a", seasons(1960, 1965, { form })]]), chiefs: [chief("p")], through: 1965 }).filter((p) => p.length === 1 && p[0]!.endYear == null).length;
    expect(stays(60)).toBe(60);
    expect(stays(20)).toBeLessThan(35);
    const first = many({ from: 1960, through: 1961, teams: new Map([["good", seasons(1960, 1961, { form: 80 })], ["poor", seasons(1960, 1961, { form: 20 })]]), chiefs: [chief("p", 1961)] });
    expect(first.every((p) => p[0]!.teamId === "good")).toBe(true);
  });

  it("leaves refused pairings, waiting moves, part-time teams and closed teams alone", () => {
    const teams = new Map([["a", seasons(1960, 1969)]]);
    const one = (over: Partial<HiringInput>) => planHiring(input({ teams, chiefs: [chief("p")], ...over }));
    expect(one({ refused: new Set(["p|a"]) })).toEqual([]);
    expect(one({ from: 1969, waiting: new Set(["a"]) })).toEqual([]);
    expect(one({ from: 1969, waiting: new Set(["p"]) })).toEqual([]);
    expect(one({ teams: new Map([["a", seasons(1960, 1969, { share: 0.1 })]]) })).toEqual([]);
    expect(one({ closedAfter: new Map([["a", 1964]]) })).toEqual([{ personId: "p", teamId: "a", startYear: 1960, endYear: 1964 }]);
    expect(one({ jobs: [{ personId: "p", teamId: "b", startYear: 1975, endYear: null }] })).toEqual([{ personId: "p", teamId: "a", startYear: 1960, endYear: 1974 }]);
  });
});
