import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jobRecords, jobsInUniverse, STARTER_CREW_CHIEFS, starterEntries, starterJobs } from "./crew-chiefs";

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
    const job = (slug: string, team: string) => starterJobs().filter((j) => j.slug === slug && j.team === team).map((j) => [j.startYear, j.endYear]);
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
    for (const j of starterJobs()) expect(teams.get(j.team)?.some((y) => y >= j.startYear && y <= j.endYear), `${j.slug} ${j.team} ${j.startYear}`).toBe(true);
  });
});

describe("careers in this universe", () => {
  const job = (id: string, teamId: string, startYear: number, endYear: number | null, over = {}) => ({ id, personId: "p", personSlug: "p" as string | null, teamId, startYear, endYear, proposalId: null as string | null, ...over });

  const seasons = (from: number, to: number, cars = 1) => new Map(Array.from({ length: to - from + 1 }, (_, i) => [from + i, cars] as const));
  const span = (rows: ReturnType<typeof jobsInUniverse>) => rows.map((r) => [r.id, r.startYear, r.endYear]);

  it("starts a crew chief with his team and keeps him there until it closes or stops entering", () => {
    const all = seasons(1949, 1991);
    expect(span(jobsInUniverse([job("a", "t", 1953, null)], new Map([["t", all]])))).toEqual([["a", 1953, null]]);
    expect(span(jobsInUniverse([job("a", "t", 1953, null)], new Map([["t", seasons(1955, 1970)], ["u", all]])))).toEqual([["a", 1955, 1970]]);
    expect(span(jobsInUniverse([job("a", "t", 1953, null)], new Map([["t", all]]), new Map([["t", 1960]])))).toEqual([["a", 1953, 1960]]);
    expect(jobsInUniverse([job("a", "t", 1961, null)], new Map([["t", all]]), new Map([["t", 1960]]))).toEqual([]);
  });

  it("has no place for him when every car of the team has a crew chief", () => {
    const first = job("first", "t", 1960, null);
    const second = job("second", "t", 1965, null, { personId: "q", personSlug: "q" });
    expect(span(jobsInUniverse([first, second], new Map([["t", seasons(1949, 1991)]])))).toEqual([["first", 1960, null]]);
    expect(jobsInUniverse([first, second], new Map([["t", seasons(1949, 1991, 2)]]))).toHaveLength(2);
    // A move made here opened the place, or filled it.
    expect(jobsInUniverse([{ ...first, endYear: 1964 }, second], new Map([["t", seasons(1949, 1991)]]))).toHaveLength(2);
    const hired = job("hired", "t", 1962, null, { personId: "h", personSlug: null, proposalId: "x" });
    expect(span(jobsInUniverse([second, hired], new Map([["t", seasons(1949, 1991)]])))).toEqual([["hired", 1962, null]]);
  });

  it("offers each crew chief once, with his first team in the register", () => {
    const all = starterEntries(() => true);
    expect(all).toHaveLength(STARTER_CREW_CHIEFS.length);
    expect(all.find((e) => e.slug === "dale-inman")).toMatchObject({ team: "petty-enterprises", startYear: 1958 });
    expect(starterEntries((t) => t === "hagan-enterprises").find((e) => e.slug === "dale-inman")).toMatchObject({ team: "hagan-enterprises", startYear: 1983 });
  });

  it("counts only seasons run, and gives crew chiefs of one team their own cars where known", () => {
    const starter = STARTER_CREW_CHIEFS.flatMap((c) => c.jobs.map((j) => ({ slug: c.slug, ...j })));
    // Two crew chiefs of one team in one season, each with cars the source names.
    const [a, b, year] = starter.flatMap((x) => starter.filter((y) => y.slug > x.slug && y.team === x.team).flatMap((y) => Object.keys(x.cars).filter((k) => y.cars[k] && !y.cars[k]!.some((n) => x.cars[k]!.includes(n))).map((k) => [x, y, k] as const)))[0]!;
    const jobs = [a, b].map((j) => ({ ...job(j.slug, "t", j.startYear, j.endYear), slug: j.slug }));
    const car = (carNumber: string, finish: number) => ({ teamId: "t", teamSlug: a.team, year: Number(year), carNumber, finish });
    const rec = jobRecords(jobs, [car(a.cars[year]![0]!, 1), car(b.cars[year]![0]!, 20)]);
    expect([...rec.get(a.slug)!]).toEqual([[Number(year), { starts: 1, top5: 1, wins: 1 }]]);
    expect([...rec.get(b.slug)!]).toEqual([[Number(year), { starts: 1, top5: 0, wins: 0 }]]);
  });
});
