import { describe, expect, it } from "vitest";
import { bySeries, edge, groupBy, headToHead, summarize, type CompareRow, type SeasonFinish } from "./compare";

let n = 0;
const row = (o: Partial<CompareRow>): CompareRow => ({
  raceId: `r${++n}`, raceName: "Race", raceHref: "/x", date: "1988-01-01", year: 1988, seriesId: "cup", trackId: "t1", trackName: "Track",
  teamId: "tm", teamName: "Team", manufacturerId: "m", manufacturerName: "Make",
  isStart: true, isWin: false, isPole: false, isTop5: false, isTop10: false, isDnf: false, isDq: false,
  startPosition: null, finishPosition: null, lapsLed: null, ...o,
});
const cupGn = { seriesIds: ["cup", "gn"], from: null, to: null };

describe("summarize", () => {
  it("a DNQ is an entry but not a start; a DQ is a start but not a DNF", () => {
    const s = summarize([row({ isStart: false }), row({ isDq: true, isDnf: true, finishPosition: 30 }), row({ isDnf: true, finishPosition: 25 })], []);
    expect(s).toMatchObject({ entries: 3, starts: 2, dnq: 1, dq: 1, dnf: 1 });
  });

  it("unknown is not zero: averages and laps led count known races only and say so", () => {
    const s = summarize([row({ finishPosition: 2, lapsLed: 10 }), row({ finishPosition: null, lapsLed: null }), row({ finishPosition: 4, lapsLed: 0 })], []);
    expect(s.avgFinish).toEqual({ value: 3, known: 2, of: 3 });
    expect(s.lapsLed).toEqual({ value: 10, known: 2, of: 3 });
    expect(summarize([row({})], []).lapsLed.value).toBeNull();
  });

  it("median, spread and percentages", () => {
    const s = summarize([row({ finishPosition: 1, isWin: true, isTop5: true, isTop10: true }), row({ finishPosition: 3, isTop5: true, isTop10: true }), row({ finishPosition: 20 })], []);
    expect(s.medianFinish.value).toBe(3);
    expect(s.finishStdDev.value).toBeCloseTo(10.41, 1);
    expect(s.winPct).toBeCloseTo(33.33, 1);
    expect(summarize([], []).winPct).toBeNull();
  });

  it("championships only from complete seasons", () => {
    const seasons: SeasonFinish[] = [
      { year: 1987, seriesId: "cup", finalPosition: 1, points: 4000, champion: true, complete: true },
      { year: 1988, seriesId: "cup", finalPosition: 1, points: 2000, champion: true, complete: false },
      { year: 1989, seriesId: "cup", finalPosition: 4, points: 3500, champion: false, complete: true },
    ];
    expect(summarize([], seasons)).toMatchObject({ championships: 1, bestPointsFinish: 1, top5PointsFinishes: 2 });
  });
});

describe("series separation", () => {
  it("never combines series; each gets its own summary", () => {
    const rows = [row({ seriesId: "cup", isWin: true }), row({ seriesId: "gn", isWin: true }), row({ seriesId: "gn", isWin: true })];
    const m = bySeries(rows, [], cupGn);
    expect(m.get("cup")!.wins).toBe(1);
    expect(m.get("gn")!.wins).toBe(2);
    expect([...m.keys()]).toEqual(["cup", "gn"]);
    expect(bySeries(rows, [], { seriesIds: ["cup"], from: null, to: null }).get("gn")).toBeUndefined();
  });

  it("season and range filters", () => {
    const rows = [row({ year: 1987, isWin: true }), row({ year: 1988, isWin: true }), row({ year: 1990, isWin: true })];
    expect(bySeries(rows, [], { seriesIds: ["cup"], from: 1988, to: 1988 }).get("cup")!.wins).toBe(1);
    expect(bySeries(rows, [], { seriesIds: ["cup"], from: 1988, to: 1991 }).get("cup")!.wins).toBe(2);
  });
});

describe("head-to-head", () => {
  it("counts shared starts only; a shared weekend is not a shared race; unknown finishes stay undecided", () => {
    const a = [row({ raceId: "x", finishPosition: 2 }), row({ raceId: "y", finishPosition: 9 }), row({ raceId: "z", finishPosition: 1 }), row({ raceId: "gnSat", seriesId: "gn", finishPosition: 1 }), row({ raceId: "q", isStart: false })];
    const b = [row({ raceId: "x", finishPosition: 5 }), row({ raceId: "y", finishPosition: 3 }), row({ raceId: "z", finishPosition: null }), row({ raceId: "cupSun", finishPosition: 1 }), row({ raceId: "q", finishPosition: 4 })];
    const h = headToHead(a, b, cupGn);
    expect(h.races.map((r) => r.raceId).sort()).toEqual(["x", "y", "z"]);
    expect(h.bySeries.get("cup")).toMatchObject({ shared: 3, decided: 2, aAhead: 1, bAhead: 1, unknown: 1, aWins: 1, bWins: 0 });
    expect(h.bySeries.get("gn")!.shared).toBe(0);
  });
});

describe("groups and edges", () => {
  it("groups by team within each series", () => {
    const g = groupBy([row({ teamId: "a", teamName: "A", isWin: true }), row({ teamId: "a", teamName: "A" }), row({ teamId: "a", teamName: "A", seriesId: "gn" })], cupGn, (r) => (r.teamId ? { id: r.teamId, name: r.teamName! } : null));
    expect(g).toHaveLength(2);
    expect(g[0]).toMatchObject({ seriesId: "cup", starts: 2, wins: 1 });
  });

  it("edge respects lower-is-better and unknowns", () => {
    expect(edge(5, 3)).toBe("A");
    expect(edge(5, 3, true)).toBe("B");
    expect(edge(3, 3)).toBe("EVEN");
    expect(edge(null, 3)).toBeNull();
  });
});
