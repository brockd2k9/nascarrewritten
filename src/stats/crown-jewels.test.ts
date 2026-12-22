import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { crownJewelsOf, jewelLines, type JewelEntry, type JewelRace } from "./crown-jewels";

const race = (over: Partial<JewelRace>): JewelRace => ({ id: "r", seasonId: "s", sequence: 1, name: "Race", trackName: "Track", type: "POINTS", date: null, crownJewel: null, ...over });

describe("which races are crown jewels", () => {
  it("finds each one once in every season of the entered schedules", () => {
    for (let year = 1949; year <= 1991; year++) {
      const { races } = JSON.parse(readFileSync(`docs/canon/schedules/${year}.json`, "utf8")) as { races: { name: string; track: string; date: string; exhibition?: boolean }[] };
      const found = [...crownJewelsOf(races.map((r, i) => race({ id: String(i), sequence: i, name: r.name, trackName: r.track, type: r.exhibition ? "EXHIBITION" : "POINTS", date: new Date(r.date) }))).values()].sort();
      const expected = [...(year >= 1959 ? ["DAYTONA_500"] : []), ...(year >= 1950 ? ["SOUTHERN_500"] : []), ...(year >= 1969 ? ["TALLADEGA_500"] : []), ...(year >= 1960 ? ["WORLD_600"] : [])];
      expect(found, String(year)).toEqual(expected);
    }
  });

  it("knows sponsor names, the last Talladega race and the Brickyard 400, and ignores look-alikes", () => {
    const m = crownJewelsOf([
      race({ id: "coke", name: "Coca-Cola 600", trackName: "Charlotte Motor Speedway" }),
      race({ id: "qual", sequence: 9, name: "World 600 Qualifier #1", trackName: "Charlotte Motor Speedway" }),
      race({ id: "augusta", name: "600 Miles at Augusta International Raceway", trackName: "Augusta International Raceway" }),
      race({ id: "spring", sequence: 5, name: "Winston 500", trackName: "Talladega Superspeedway", date: new Date("1997-05-10") }),
      race({ id: "fall", sequence: 28, name: "DieHard 500", trackName: "Talladega Superspeedway", date: new Date("1997-10-12") }),
      race({ id: "brick", name: "Brickyard 400", trackName: "Indianapolis Motor Speedway" }),
      race({ id: "twin", name: "Daytona 500 Twin 125", trackName: "Daytona International Speedway", type: "EXHIBITION" }),
    ]);
    expect(Object.fromEntries(m)).toEqual({ coke: "WORLD_600", fall: "TALLADEGA_500", brick: "BRICKYARD_400" });
  });

  it("lets the administrator override the automatic choice", () => {
    const daytona = { name: "Daytona 500", trackName: "Daytona International Speedway" };
    expect(crownJewelsOf([race({ ...daytona, crownJewel: "NONE" })]).size).toBe(0);
    const m = crownJewelsOf([race({ id: "auto", ...daytona }), race({ id: "chosen", name: "Renamed 500", crownJewel: "DAYTONA_500" })]);
    expect([...m]).toEqual([["chosen", "DAYTONA_500"]]);
  });
});

describe("crown jewel lines", () => {
  const entry = (over: Partial<JewelEntry>): JewelEntry => ({ jewel: "DAYTONA_500", seasonId: "s1", subjectId: "a", isStart: true, isWin: false, isPole: false, isTop5: false, isTop10: false, lapsLed: 0, finishPosition: 20, ...over });
  const win = { isWin: true, isTop5: true, isTop10: true, finishPosition: 1, lapsLed: 100 };
  it("adds up starts, wins by race, laps led and finishes, best first", () => {
    const [b, a] = jewelLines([
      entry({}),
      entry({ seasonId: "s2", isStart: false, finishPosition: null, lapsLed: null }),
      entry({ subjectId: "b", ...win }),
      entry({ subjectId: "b", ...win, jewel: "SOUTHERN_500" }),
      entry({ subjectId: "b", ...win, jewel: "SOUTHERN_500", seasonId: "s2", lapsLed: null }),
      entry({ subjectId: null }),
    ]);
    expect(b).toMatchObject({ subjectId: "b", starts: 3, wins: 3, top5: 3, lapsLed: 200, lapsLedKnown: 2, best: 1, avgFinish: 1, winsBy: { DAYTONA_500: 1, SOUTHERN_500: 2 }, different: 2, bestSeasonWins: 2 });
    expect(a).toMatchObject({ subjectId: "a", starts: 1, wins: 0, best: 20, different: 0, bestSeasonWins: 0 });
  });
});
