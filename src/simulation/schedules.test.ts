import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { slugify } from "@/lib/slug";
import { isAttribute, ratingValue } from "./attributes";

/** The committed schedules and lineups that scripts/schedules-enter.ts loads. */
type Race = { name: string; date: string; track: string; layout: string; laps: number; purse: number | null; exhibition?: boolean; entries: (string | null)[][] };
const read = (f: string) => JSON.parse(readFileSync(`docs/canon/schedules/${f}.json`, "utf8"));
const layouts = new Map<string, Set<string>>(
  read("tracks").tracks.map((t: { name: string; layouts: { name: string }[] }) => [t.name, new Set(t.layouts.map((l) => l.name))]),
);
const years = Array.from({ length: 44 }, (_, i) => 1949 + i);
const races = new Map<number, Race[]>(years.map((y) => [y, read(String(y)).races]));
const isExhibition = (r: Race) => /^(Busch Clash|The Winston|Daytona Twin \d+ No\. [12]|Daytona 100 Qualifier)$/.test(r.name);

describe("real schedules, 1949-1992", () => {
  it.each(years)("%i: every race can be simulated", (year) => {
    const list = races.get(year)!;
    expect(list.length).toBeGreaterThanOrEqual(8);
    for (const r of list) {
      const at = `${r.date} ${r.name}`;
      expect(layouts.get(r.track)?.has(r.layout), at).toBe(true);
      expect(r.laps, at).toBeGreaterThan(0);
      // The approved 1949 season records its own purses, some of them unknown.
      if (year > 1949) expect(r.purse, at).toBeGreaterThan(0);
      expect(r.entries.length, at).toBeGreaterThanOrEqual(2);
      const drivers = r.entries.map((e) => e[0]);
      expect(new Set(drivers).size, `${at}: a driver is entered twice`).toBe(drivers.length);
    }
    expect(list.map((r) => r.date)).toEqual(list.map((r) => r.date).sort());
  });

  it("exhibitions start when they really did and are marked as exhibitions", () => {
    for (const y of years) {
      const names = races.get(y)!.map((r) => r.name);
      expect(names.includes("Busch Clash"), `Clash ${y}`).toBe(y >= 1979);
      expect(names.includes("The Winston"), `Winston ${y}`).toBe(y >= 1985);
      if (y >= 1972) expect(names.filter((n) => n.startsWith("Daytona Twin 125")).length, `Twins ${y}`).toBe(2);
      for (const r of races.get(y)!) expect(!!r.exhibition, `${y} ${r.name}`).toBe(isExhibition(r));
    }
  });
});

describe("starting ratings", () => {
  const ratings = read("ratings") as Record<"drivers" | "teams", Record<string, Record<string, [number, number][]>>>;
  // From 1992 the expansion adds Grand National ratings and ratings for the 1992 Cup newcomers.
  const extra = (f: string) => JSON.parse(readFileSync(`docs/canon/expansion-1987-1991/${f}.json`, "utf8")) as Partial<Record<"drivers" | "teams", Record<string, Record<string, unknown>>>>;
  const later = [extra("gn-ratings"), extra("cup-ratings-1992")];
  const first = (periods: unknown) => (Array.isArray(periods) ? ((periods[0] as [number, number] | undefined)?.[0] ?? Infinity) : Infinity);
  const rated = (group: "drivers" | "teams", name: string, attribute: string, year: number) =>
    (ratings[group][slugify(name)]?.[attribute]?.[0]?.[0] ?? Infinity) <= year || (year >= 1992 && later.some((f) => first(f[group]?.[slugify(name)]?.[attribute]) <= year));

  it("are whole numbers from 1 to 100 for known attributes, in season order", () => {
    for (const [group, subject] of [["drivers", "DRIVER"], ["teams", "TEAM"]] as const) {
      for (const [slug, attributes] of Object.entries(ratings[group])) {
        for (const [attribute, periods] of Object.entries(attributes)) {
          expect(isAttribute(subject, attribute), `${slug} ${attribute}`).toBe(true);
          periods.forEach(([from, value], i) => {
            expect(ratingValue.safeParse(value).success, `${slug} ${attribute} ${from}`).toBe(true);
            if (i) expect(from, `${slug} ${attribute}`).toBeGreaterThan(periods[i - 1]![0]);
          });
        }
      }
    }
  });

  // 1949 entries come from the approved archive, which names a few cars the results source does not.
  it.each(years.slice(1))("%i: every entrant is rated by the season they race", (year) => {
    for (const r of races.get(year)!) {
      for (const [driver, team] of r.entries) {
        expect(rated("drivers", driver!, "rawSpeed", year), `${r.name}: ${driver}`).toBe(true);
        if (team) expect(rated("teams", team, "equipment", year), `${r.name}: ${team}`).toBe(true);
      }
    }
  });
});
