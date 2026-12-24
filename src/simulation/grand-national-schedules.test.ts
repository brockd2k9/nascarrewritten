import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { slugify } from "@/lib/slug";
import { isAttribute, ratingValue } from "./attributes";

/** The committed Grand National files (docs/canon/schedules/grand-national) that schedules-enter.ts and ratings-enter.ts load. */
type Race = { name: string; date: string; datePrecision?: string; between?: [string, string]; track: string; layout: string; laps: number; miles: number; purse: number; entries: (string | null)[][] };
type Track = { name: string; layouts: { name: string; miles: number }[] };
const read = (f: string) => JSON.parse(readFileSync(`docs/canon/schedules/${f}.json`, "utf8"));
const layouts = new Map<string, number>([...read("tracks").tracks, ...read("grand-national/tracks").tracks].flatMap((t: Track) => t.layouts.map((l) => [`${t.name}|${l.name}`, l.miles] as const)));
const years = Array.from({ length: 8 }, (_, i) => 1984 + i);
const races = new Map<number, Race[]>(years.map((y) => [y, read(`grand-national/${y}`).races]));

describe("Grand National schedules, 1984-1991", () => {
  it("has every race of every season", () => {
    expect(years.map((y) => races.get(y)!.length)).toEqual([29, 27, 31, 27, 30, 29, 31, 31]);
  });

  it.each(years)("%i: every race can be simulated, in order, with no driver entered twice", (year) => {
    const list = races.get(year)!;
    for (const r of list) {
      const at = `${r.date} ${r.name}`;
      const miles = layouts.get(`${r.track}|${r.layout}`);
      expect(miles, at).toBeGreaterThan(0);
      expect(Math.abs(r.laps * miles! - r.miles), at).toBeLessThan(0.2);
      expect(r.purse, at).toBeGreaterThan(0);
      expect(r.entries.length, at).toBeGreaterThanOrEqual(19);
      expect(new Set(r.entries.map((e) => e[0])).size, at).toBe(r.entries.length);
      expect(r.date.startsWith(String(year)), at).toBe(true);
      // A day that is not known says so, and gives the days it lies between.
      expect(!!r.datePrecision, at).toBe(!!r.between);
      if (r.between) expect(r.between[0] < r.date && r.date < r.between[1], at).toBe(true);
    }
    const dates = list.map((r) => r.date);
    expect(dates).toEqual([...new Set(dates)].sort());
  });

  it("gives cars no sponsor in place of a team", () => {
    const teams = new Set([...races.values()].flat().flatMap((r) => r.entries.map((e) => e[1])));
    for (const sponsor of ["Budweiser", "Heinz Ketchup", "Advance Auto Parts", "Goodwrench", "Coca-Cola"]) expect(teams.has(sponsor), sponsor).toBe(false);
  });

  it("shares its drivers with the Cup series under one name", () => {
    const cup = new Set(years.flatMap((y) => read(String(y)).races.flatMap((r: Race) => r.entries.map((e) => e[0]))));
    const gn = new Set([...races.values()].flat().flatMap((r) => r.entries.map((e) => e[0])));
    for (const d of ["Dale Earnhardt", "Darrell Waltrip", "Geoff Bodine", "Harry Gant", "Dale Jarrett", "Bobby Hillin Jr."]) expect(cup.has(d) && gn.has(d), d).toBe(true);
    const cupSlugs = new Map([...cup].map((d) => [slugify(d as string), d]));
    for (const d of gn) if (cupSlugs.has(slugify(d!))) expect(cupSlugs.get(slugify(d!))).toBe(d);
  });
});

describe("starting Grand National ratings", () => {
  const ratings = read("grand-national/ratings") as Record<"drivers" | "teams", Record<string, Record<string, [number, number][]>>>;

  it("are whole numbers from 1 to 100 for known attributes, in season order", () => {
    for (const [group, subject] of [["drivers", "DRIVER"], ["teams", "TEAM"]] as const) {
      for (const [slug, attributes] of Object.entries(ratings[group])) {
        for (const [attribute, periods] of Object.entries(attributes)) {
          expect(isAttribute(subject, attribute), `${slug} ${attribute}`).toBe(true);
          periods.forEach(([from, value], i) => {
            expect(ratingValue.safeParse(value).success, `${slug} ${attribute} ${from}`).toBe(true);
            if (i) expect(from).toBeGreaterThan(periods[i - 1]![0]);
          });
        }
      }
    }
  });

  it.each(years)("%i: every entrant is rated by the season they race", (year) => {
    const rated = (group: "drivers" | "teams", name: string, attribute: string) => (ratings[group][slugify(name)]?.[attribute]?.[0]?.[0] ?? Infinity) <= year;
    for (const r of races.get(year)!) {
      for (const [driver, team] of r.entries) {
        expect(rated("drivers", driver!, "rawSpeed"), `${r.name}: ${driver}`).toBe(true);
        if (team) expect(rated("teams", team, "equipment"), `${r.name}: ${team}`).toBe(true);
      }
    }
  });
});
