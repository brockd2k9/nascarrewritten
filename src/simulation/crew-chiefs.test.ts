import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jobRecords, jobsInUniverse, STARTER_CREW_CHIEFS } from "./crew-chiefs";

const allJobs = () => STARTER_CREW_CHIEFS.flatMap(({ slug, jobs }) => jobs.map((j) => ({ slug, ...j })));

describe("the crew chief starter list", () => {
  it("names each crew chief once, with a career that covers every job", () => {
    expect(STARTER_CREW_CHIEFS.length).toBeGreaterThan(100);
    expect(new Set(STARTER_CREW_CHIEFS.map((c) => c.slug)).size).toBe(STARTER_CREW_CHIEFS.length);
    expect(new Set(STARTER_CREW_CHIEFS.map((c) => `${c.firstName} ${c.lastName}`)).size).toBe(STARTER_CREW_CHIEFS.length);
    for (const c of STARTER_CREW_CHIEFS) {
      expect(c.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(c.jobs.length, c.slug).toBeGreaterThan(0);
      for (const j of c.jobs) {
        expect(j.startYear, c.slug).toBeGreaterThanOrEqual(c.careerFrom);
        expect(j.endYear, c.slug).toBeGreaterThanOrEqual(j.startYear);
        expect(j.endYear, c.slug).toBeLessThanOrEqual(c.careerTo);
        expect(j.startYear, c.slug).toBeLessThanOrEqual(1991);
        expect(j.source, c.slug).toMatch(/^(Wikipedia|NASCAR Hall of Fame)/);
      }
    }
  });

  it("gives one job one row: two at the same team only if he left in between", () => {
    for (const c of STARTER_CREW_CHIEFS) {
      for (const [i, a] of c.jobs.entries()) {
        for (const b of c.jobs.slice(i + 1).filter((j) => j.team === a.team)) {
          expect(b.startYear, `${c.slug} ${a.team}`).toBeGreaterThan(a.endYear);
          expect(c.jobs.some((j) => j.team !== a.team && j.startYear <= b.startYear && j.endYear >= a.endYear), `${c.slug} ${a.team}`).toBe(true);
        }
      }
    }
  });

  it("has the long careers whole", () => {
    const job = (slug: string, team: string) => allJobs().filter((j) => j.slug === slug && j.team === team).map((j) => [j.startYear, j.endYear]);
    expect(job("leonard-wood", "wood-brothers-racing")).toEqual([[1953, 1999]]);
    expect(job("dale-inman", "petty-enterprises")).toEqual([[1958, 1981], [1986, 1990]]);
    expect(job("harry-hyde", "k-and-k-insurance-racing")).toEqual([[1965, 1977]]);
    expect(job("jimmy-fennig", "bobby-allison-motorsports")).toEqual([[1990, 1996]]);
  });

  it("names teams that raced during the job", () => {
    const slug = (n: string) => n.toLowerCase().replace(/[.']/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const teams = new Map<string, number[]>();
    for (let y = 1949; y <= 1991; y++) {
      const file = `docs/canon/schedules/${y}.json`;
      if (!existsSync(file)) continue;
      const { races } = JSON.parse(readFileSync(file, "utf8")) as { races: { entries?: [string, string | null, string, string][] }[] };
      for (const t of new Set(races.flatMap((r) => (r.entries ?? []).map((e) => slug(e[1] ?? ""))))) teams.set(t, [...(teams.get(t) ?? []), y]);
    }
    for (const j of allJobs()) expect(teams.get(j.team)?.some((y) => y >= j.startYear && y <= j.endYear), `${j.slug} ${j.team} ${j.startYear}`).toBe(true);
  });
});

describe("careers in this universe", () => {
  const job = (id: string, teamId: string, startYear: number, endYear: number | null) => ({ id, teamId, startYear, endYear });

  it("a job lasts until the team closes or enters no more cars", () => {
    const last = new Map([["t", 1970], ["u", 1991]]);
    expect(jobsInUniverse([job("a", "t", 1960, null), job("b", "u", 1960, null), job("c", "t", 1960, 1965)], last).map((j) => j.endYear)).toEqual([1970, null, 1965]);
    expect(jobsInUniverse([job("a", "u", 1960, null)], last, new Map([["u", 1980]]))[0]!.endYear).toBe(1980);
  });

  it("counts only seasons run, and shares a team's car numbers among its crew chiefs", () => {
    const car = (year: number, carNumber: string, finish: number) => ({ teamId: "t", year, carNumber, finish });
    const rec = jobRecords([job("a", "t", 1960, null), job("b", "t", 1961, null)], [car(1960, "1", 1), car(1960, "2", 9), car(1961, "1", 1), car(1961, "2", 9)]);
    expect([...rec.get("a")!]).toEqual([[1960, { starts: 2, top5: 1, wins: 1 }], [1961, { starts: 1, top5: 1, wins: 1 }]]);
    expect([...rec.get("b")!]).toEqual([[1961, { starts: 1, top5: 0, wins: 0 }]]);
  });
});
