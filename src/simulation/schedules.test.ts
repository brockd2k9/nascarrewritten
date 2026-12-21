import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The committed schedules and lineups that scripts/schedules-enter.ts loads. */
type Race = { name: string; date: string; track: string; layout: string; laps: number; purse: number | null; exhibition?: boolean; entries: (string | null)[][] };
const read = (f: string) => JSON.parse(readFileSync(`docs/canon/schedules/${f}.json`, "utf8"));
const layouts = new Map<string, Set<string>>(
  read("tracks").tracks.map((t: { name: string; layouts: { name: string }[] }) => [t.name, new Set(t.layouts.map((l) => l.name))]),
);
const years = Array.from({ length: 43 }, (_, i) => 1949 + i);
const races = new Map<number, Race[]>(years.map((y) => [y, read(String(y)).races]));
const isExhibition = (r: Race) => /^(Busch Clash|The Winston|Daytona Twin \d+ No\. [12]|Daytona 100 Qualifier)$/.test(r.name);

describe("real schedules, 1949-1991", () => {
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
