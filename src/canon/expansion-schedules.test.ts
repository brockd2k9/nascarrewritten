import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyTrack } from "@/lib/track-class";
import { parseHistorical } from "@/historical/parse";
import { exclusion, isOpenSeat, OPEN_SEAT, universeDeath } from "@/lib/expansion";

/**
 * The 1987–1992 expansion schedules (docs/canon/expansion-1987-1991), checked
 * against the administrator's rules: Texas World Speedway on the Cup schedule
 * at the end of July every year, a 26-race Grand National Series on Saturdays,
 * mostly short tracks, Cup on Sundays, shared and standalone weekends.
 */
const YEARS = [1987, 1988, 1989, 1990, 1991, 1992];
interface Race { name: string; date: string; track: string; layout: string; laps: number; exhibition?: boolean; entries: [string, string | null, string | null, string | null][]; sharedWithCup?: string | null }
const load = (f: string) => JSON.parse(readFileSync(`docs/canon/expansion-1987-1991/${f}`, "utf8")) as { year: number; races: Race[] };
const tracks = (JSON.parse(readFileSync("docs/canon/schedules/tracks.json", "utf8")) as { tracks: { name: string; layouts: { name: string; miles: number | null; shape: string }[] }[] }).tracks;
const layout = (r: Race) => tracks.find((t) => t.name === r.track)?.layouts.find((l) => l.name === r.layout);
const day = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
const TWS = "Texas World Speedway";

describe.each(YEARS)("%i schedules", (year) => {
  const cup = load(`cup-${year}.json`).races;
  const gn = load(`gn-${year}.json`).races;
  const points = cup.filter((r) => !r.exhibition);

  it("every race runs on a track and layout in the verified register", () => {
    for (const r of [...cup, ...gn]) expect(layout(r), `${r.name} at ${r.track} / ${r.layout}`).toBeDefined();
  });

  it("Cup: Texas World Speedway once, on the last Sunday of July", () => {
    const tws = points.filter((r) => r.track === TWS);
    expect(tws).toHaveLength(1);
    const d = new Date(`${tws[0]!.date}T00:00:00Z`);
    expect(d.getUTCMonth()).toBe(6);
    expect(d.getUTCDay()).toBe(0);
    expect(d.getUTCDate()).toBeGreaterThan(31 - 7);
    expect(tws[0]!.laps * 2).toBe(400);
  });

  it("Cup points races run on Sundays, never two on one day", () => {
    for (const r of points) expect(day(r.date), `${r.name} ${r.date}`).toBe(0);
    expect(new Set(points.map((r) => r.date)).size).toBe(points.length);
  });

  it("Grand National: exactly 26 races, all on Saturdays, one per Saturday", () => {
    expect(gn).toHaveLength(26);
    for (const r of gn) expect(day(r.date), `${r.name} ${r.date}`).toBe(6);
    expect(new Set(gn.map((r) => r.date)).size).toBe(26);
    expect(gn.every((r) => !r.exhibition)).toBe(true);
  });

  it("Grand National: a majority of short tracks", () => {
    const short = gn.filter((r) => classifyTrack({ lengthMiles: layout(r)!.miles, shape: layout(r)!.shape }) === "SHORT_TRACK").length;
    expect(short / gn.length).toBeGreaterThan(0.5);
  });

  it("Grand National: no Cup schedule copy, Texas World the Saturday before the Cup race", () => {
    const tws = gn.filter((r) => r.track === TWS);
    expect(tws).toHaveLength(1);
    const cupTws = points.find((r) => r.track === TWS)!;
    expect(tws[0]!.sharedWithCup).toBe(cupTws.date);
    const venuesCup = new Set(points.map((r) => r.track));
    expect(gn.filter((r) => !venuesCup.has(r.track)).length).toBeGreaterThan(0);
    expect(gn.map((r) => r.track)).not.toEqual(points.slice(0, 26).map((r) => r.track));
  });

  it("shared weekends pair a Grand National Saturday with a Cup Sunday at the same track; standalone weekends exist", () => {
    const shared = gn.filter((r) => r.sharedWithCup);
    expect(shared.length).toBeGreaterThan(0);
    for (const g of shared) {
      const c = points.find((r) => r.date === g.sharedWithCup && r.track === g.track);
      expect(c, `${g.name} ${g.date}`).toBeDefined();
      expect(new Date(`${g.sharedWithCup}T00:00:00Z`).getTime() - new Date(`${g.date}T00:00:00Z`).getTime()).toBe(86_400_000);
    }
    expect(gn.filter((r) => !r.sharedWithCup).length).toBeGreaterThan(0);
  });

  it("Grand National lineups come from real fields, say where from, and repeat no driver in a race", () => {
    for (const r of gn) {
      expect(r.entries.length, `${r.date} ${r.name}`).toBeGreaterThanOrEqual(20);
      expect((r as Race & { entriesFrom?: string }).entriesFrom, `${r.date} ${r.name}`).toBeTruthy();
      const drivers = r.entries.map((e) => e[0]);
      expect(new Set(drivers).size, `${r.date} ${r.name}`).toBe(drivers.length);
    }
    // Races held in reality take that race's field (1992 gave three big-track
    // dates back to short tracks, so it keeps one real race fewer).
    expect(gn.filter((r) => (r as Race & { entriesFrom?: string }).entriesFrom!.startsWith(`real ${year} race`)).length).toBeGreaterThanOrEqual(year === 1992 ? 18 : 19);
  });

  it("Blake Roberts, the administrator's fictional driver, races every Grand National race from 1989, and in no Cup race", () => {
    const blake = (r: Race) => r.entries.some((e) => e[0] === "Blake Roberts");
    expect(gn.every(blake)).toBe(year >= 1989);
    expect(gn.some(blake)).toBe(year >= 1989);
    expect(cup.some(blake)).toBe(false);
    // His Cicci ride: the No. 34 Buick in 1989 and 1990 (nobody else in it),
    // a second Cicci-Welliver Buick, the No. 84, in 1991 (carried into 1992 as a proposal).
    const ride = { 1989: ["Frank Cicci Racing", "34"], 1990: ["Frank Cicci Racing", "34"], 1991: ["Cicci-Welliver Racing", "84"], 1992: ["Cicci-Welliver Racing", "84"] }[year as 1989];
    if (ride)
      for (const r of gn) {
        expect(r.entries.find((e) => e[0] === "Blake Roberts"), r.name).toEqual(["Blake Roberts", ...ride, "Buick"]);
        expect(r.entries.filter((e) => e[1] === ride[0] && e[2] === ride[1]).length, r.name).toBe(1);
      }
    if (year >= 1991) for (const r of gn) expect(r.entries.some((e) => e[0] === "Todd Bodine" && e[2] === "34"), r.name).toBe(true);
  });

  it("the Talladega summer race no longer meets Texas World", () => {
    const tws = points.find((r) => r.track === TWS)!;
    const tal = points.filter((r) => r.track.startsWith("Talladega"));
    for (const r of tal) expect(r.date).not.toBe(tws.date);
  });
});

describe("track classification", () => {
  it("goes by length and shape, unknown stays unknown", () => {
    expect(classifyTrack({ lengthMiles: 0.526, shape: "OVAL" })).toBe("SHORT_TRACK");
    expect(classifyTrack({ lengthMiles: 1, shape: "OVAL" })).toBe("INTERMEDIATE");
    expect(classifyTrack({ lengthMiles: 1.5, shape: "TRI_OVAL" })).toBe("INTERMEDIATE");
    expect(classifyTrack({ lengthMiles: 2, shape: "OVAL" })).toBe("SUPERSPEEDWAY");
    expect(classifyTrack({ lengthMiles: 2.45, shape: "ROAD_COURSE" })).toBe("ROAD_COURSE");
    expect(classifyTrack({ lengthMiles: null, shape: "OVAL" })).toBe("UNKNOWN");
  });
});

describe("lineup exclusions", () => {
  it("rules out the dead, the retired and closed teams; keeps everyone else", () => {
    expect(exclusion("1987-02-15", 1987, { deathDate: new Date("1983-06-01"), retiredAfterYear: null }, undefined)).toMatch(/died in 1983/);
    expect(exclusion("1987-02-15", 1987, { deathDate: null, retiredAfterYear: 1986 }, undefined)).toMatch(/retired after 1986/);
    expect(exclusion("1987-02-15", 1987, { deathDate: null, retiredAfterYear: 1987 }, undefined)).toBeNull();
    expect(exclusion("1987-02-15", 1987, undefined, { closedAfterYear: 1986 })).toMatch(/closed after 1986/);
    expect(exclusion("1987-02-15", 1987, { deathDate: new Date("1987-06-01"), retiredAfterYear: null }, undefined)).toBeNull();
  });

  it("Kyle Petty's 1983 death carries into every expansion lineup", () => {
    const death = universeDeath("kyle-petty", null);
    expect(death?.getUTCFullYear()).toBe(1983);
    for (const year of YEARS)
      for (const r of load(`cup-${year}.json`).races)
        for (const e of r.entries.filter((x) => x[0] === "Kyle Petty")) expect(exclusion(r.date, year, { deathDate: death, retiredAfterYear: null }, undefined)).not.toBeNull();
    expect(universeDeath("richard-petty", null)).toBeNull();
  });
});

describe.each([
  ["1987-1991", [1987, 1988, 1989, 1990, 1991]],
  ["1992", [1992]],
] as const)("%s Grand National real-life reference import", (file, years) => {
  const csv = readFileSync(`docs/canon/expansion-1987-1991/real-life-gn-${file}.csv`, "utf8");
  const all = JSON.parse(readFileSync("docs/canon/expansion-1987-1991/real-gn-results.json", "utf8")) as { seasons: Record<string, { results: { driver: string; finish: number }[] }[]> };
  const real = { seasons: Object.fromEntries(Object.entries(all.seasons).filter(([y]) => (years as readonly number[]).includes(Number(y)))) };
  const { lines, errors } = parseHistorical(csv);

  it("holds exactly its own seasons", () => {
    expect([...new Set(lines.map((l) => l.year))].sort()).toEqual([...years]);
  });

  it("parses with no errors, every line sourced and publishable once approved", () => {
    expect(errors).toEqual([]);
    expect(lines.filter((l) => l.errors.length)).toEqual([]);
    for (const l of lines) {
      expect(l.confidence).toBe("SINGLE_SOURCE");
      expect(l.sourceUrl).toMatch(/^https:\/\/www\.driveraverages\.com\//);
      expect(l.year).toBeGreaterThanOrEqual(1987);
      expect(l.completeFields).not.toContain("points");
    }
  });

  it("totals every real race exactly once", () => {
    for (const [year, races] of Object.entries(real.seasons)) {
      const ofYear = lines.filter((l) => l.year === Number(year));
      expect(ofYear.reduce((n, l) => n + l.values.starts!, 0)).toBe(races.reduce((n, r) => n + r.results.length, 0));
      expect(ofYear.reduce((n, l) => n + l.values.wins!, 0)).toBe(races.length);
    }
  });
});

describe("1992", () => {
  const cup = load("cup-1992.json").races;
  const points = cup.filter((r) => !r.exhibition);

  it("the real Cup schedule: 29 points races plus Texas World, and the Clash, the 125s and The Winston", () => {
    expect(points).toHaveLength(30);
    expect(cup.filter((r) => r.exhibition).map((r) => r.name)).toEqual(["Busch Clash", "Daytona Twin 125 No. 1", "Daytona Twin 125 No. 2", "The Winston"]);
    expect(points[0]).toMatchObject({ name: "Daytona 500", date: "1992-02-16" });
    expect(points.at(-1)).toMatchObject({ name: "Hooters 500", date: "1992-11-15", track: "Atlanta Motor Speedway" });
  });

  it("Penske Racing South's No. 2 Pontiac is in the real field of every points race (the loader enters it as an open seat)", () => {
    for (const r of points) expect(r.entries.filter((e) => e[1] === "Penske Racing South" && e[2] === "2" && e[3] === "Pontiac"), r.name).toHaveLength(1);
  });

  it("the Grand National ride carried into 1992 is a proposal, not a decision", () => {
    const rides = (JSON.parse(readFileSync("docs/canon/expansion-1987-1991/gn-1992.json", "utf8")) as { rides: { driver: string; approved?: boolean }[] }).rides;
    expect(rides).toEqual([expect.objectContaining({ driver: "Blake Roberts", approved: false })]);
    for (const y of [1989, 1990, 1991]) {
      const earlier = (JSON.parse(readFileSync(`docs/canon/expansion-1987-1991/gn-${y}.json`, "utf8")) as { rides: { approved?: boolean }[] }).rides;
      expect(earlier.every((r) => r.approved === undefined)).toBe(true);
    }
  });

  it("an open seat is a car with no driver and the open-seat name; a named driver is never one", () => {
    expect(isOpenSeat({ driverId: null, recordedDriverName: OPEN_SEAT })).toBe(true);
    expect(isOpenSeat({ driverId: "p1", recordedDriverName: OPEN_SEAT })).toBe(false);
    expect(isOpenSeat({ driverId: null, recordedDriverName: "Rusty Wallace" })).toBe(false);
  });
});
