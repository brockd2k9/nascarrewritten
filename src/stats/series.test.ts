/**
 * TEST DATA ONLY: placeholder drivers, tracks and series. Proves that the
 * engine keeps every series apart (Cup and Grand National).
 */
import { describe, expect, it } from "vitest";
import { append, computeAll, computeSeries } from "./engine";
import { entries, input, race, season } from "./test-fixtures";
import type { EngineInput } from "./types";

/** Same weekend, same track: GN Saturday (driver "a" wins), Cup Sunday ("b" wins). */
function twoSeries(): EngineInput[] {
  const cup = input([season("cup-1988", 1988)], [race("cup-r1", "cup-1988", 1, { trackId: "track-x" })], entries("cup-r1", ["b", "a", "c"]));
  const gn: EngineInput = {
    ...input([{ ...season("gn-1988", 1988), seriesId: "gn" }], [race("gn-r1", "gn-1988", 1, { trackId: "track-x" })], [
      ...entries("gn-r1", ["a", "d"], { a: { teamId: "team-gn-a", carNumber: "7" } }),
    ]),
    seriesId: "gn",
    keyPrefix: "gn|",
  };
  return [cup, gn];
}

describe("series independence", () => {
  const out = computeSeries(twoSeries());
  const line = (key: string) => out.statLines.find((l) => l.key === key);

  it("a Grand National win is not a Cup win, and keys never collide", () => {
    expect(line("CAREER|DRIVER|a|-|-")?.wins).toBe(0);
    expect(line("CAREER|DRIVER|a|-|-")?.starts).toBe(1);
    expect(line("gn|CAREER|DRIVER|a|-|-")?.wins).toBe(1);
    expect(line("gn|CAREER|DRIVER|a|-|-")?.seriesId).toBe("gn");
    expect(new Set(out.statLines.map((l) => l.key)).size).toBe(out.statLines.length);
    expect(new Set(out.eventAggregates.map((e) => e.key)).size).toBe(out.eventAggregates.length);
  });

  it("one driver has two separate entries and results on the same weekend", () => {
    const a = out.entryStats.filter((e) => e.driverId === "a");
    expect(a.map((e) => e.raceId).sort()).toEqual(["cup-r1", "gn-r1"]);
    expect(a.find((e) => e.raceId === "gn-r1")?.teamId).toBe("team-gn-a");
    expect(a.find((e) => e.raceId === "cup-r1")?.teamId).toBe("team-a");
  });

  it("standings stay in their own season", () => {
    const cupFinal = out.standings.filter((s) => s.seasonId === "cup-1988" && s.championship === "DRIVER");
    const gnFinal = out.standings.filter((s) => s.seasonId === "gn-1988" && s.championship === "DRIVER");
    expect(cupFinal.find((s) => s.position === 1)?.driverId).toBe("b");
    expect(gnFinal.find((s) => s.position === 1)?.driverId).toBe("a");
    expect(gnFinal.some((s) => s.driverId === "b")).toBe(false);
  });

  it("records are attributed to their series", () => {
    expect(out.records.every((r) => r.seriesId === "cup" || r.seriesId === "gn")).toBe(true);
    const wins = out.records.filter((r) => r.recordKey === "career.wins");
    expect(wins.filter((r) => r.seriesId === "cup").map((r) => r.subjectId)).toEqual(["b"]);
    expect(wins.filter((r) => r.seriesId === "gn").map((r) => r.subjectId)).toEqual(["a"]);
  });

  it("adding a Grand National season changes no Cup row", () => {
    const [cup] = twoSeries();
    const alone = computeAll(cup!);
    const cupRows = (o: typeof out) => JSON.stringify(o.statLines.filter((l) => l.seriesId === "cup"));
    expect(cupRows(out)).toBe(cupRows(alone));
    expect(JSON.stringify(out.standings.filter((s) => s.seasonId === "cup-1988"))).toBe(JSON.stringify(alone.standings));
  });
});

describe("merging very large series outputs", () => {
  it("appends a million rows without overflowing the call stack", () => {
    // push(...rows) threw "Maximum call stack size exceeded" once the archive's
    // standings passed a few hundred thousand rows, and every save that
    // rebuilt statistics failed.
    const rows = Array.from({ length: 1_000_000 }, (_, i) => i);
    expect(() => [].push(...(rows as never[]))).toThrow(RangeError);
    const out: number[] = [1];
    append(out, rows);
    expect(out.length).toBe(1_000_001);
    expect(out[1_000_000]).toBe(999_999);
  });
});
