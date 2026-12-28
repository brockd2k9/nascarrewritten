import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseHistorical } from "./parse";

/** The committed reference files that scripts/real-life-enter.ts imports on deploy. */
const FILES = [
  "docs/canon/real-life/real-life-cup-1949-1992.csv",
  "docs/canon/expansion-1987-1991/real-life-gn-1987-1991.csv",
  "docs/canon/expansion-1987-1991/real-life-gn-1992.csv",
];

describe.each(FILES)("%s", (file) => {
  const { lines, errors } = parseHistorical(readFileSync(file, "utf8"));
  it("parses with no errors and every line publishable once approved", () => {
    expect(errors).toEqual([]);
    expect(lines.length).toBeGreaterThan(100);
    expect(lines.filter((l) => l.errors.length)).toEqual([]);
    expect(lines.every((l) => l.confidence === "VERIFIED" || l.confidence === "SINGLE_SOURCE")).toBe(true);
    expect(lines.every((l) => l.sourceTitle)).toBe(true);
  });
});

describe("real Cup figures 1949–1992", () => {
  const { lines } = parseHistorical(readFileSync(FILES[0]!, "utf8"));
  const season = (driver: string, year: number) => lines.find((l) => l.driverName === driver && l.year === year)!;
  it("has one champion a season, the real one", () => {
    const champs = new Map(lines.filter((l) => l.year != null && l.values.finalPosition === 1).map((l) => [l.year!, l.driverName]));
    expect(champs.size).toBe(44);
    expect(champs.get(1949)).toBe("Red Byron");
    expect(champs.get(1967)).toBe("Richard Petty");
    expect(champs.get(1987)).toBe("Dale Earnhardt");
    expect(champs.get(1992)).toBe("Alan Kulwicki");
  });
  it("carries the real seasons and adds careers up from them", () => {
    expect(season("Richard Petty", 1967).values).toMatchObject({ wins: 27, starts: 48 });
    expect(season("Dale Earnhardt", 1987).values).toMatchObject({ wins: 11, top5: 21, finalPosition: 1 });
    const career = lines.find((l) => l.driverName === "Richard Petty" && l.year == null)!;
    expect(career.values).toMatchObject({ wins: 200, championships: 7 });
    expect(career.completeFields).not.toContain("dnf");
  });
});
