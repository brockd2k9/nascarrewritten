import { describe, expect, it } from "vitest";
import { ordinalWord, raceDocs, seasonDocs, type NEntry, type NRace, type NRaceInput, type NStanding } from "./sim-news";

const entry = (n: number, over: Partial<NEntry> = {}): NEntry => ({
  personId: `p${n}`,
  slug: `driver-${n}`,
  name: `Driver${n} Last${n}`,
  last: `Last${n}`,
  carNumber: String(n),
  teamId: `t${n}`,
  teamName: `Team ${n}`,
  makeName: "Hudson",
  start: n,
  finish: n,
  laps: 200,
  lapsLed: 0,
  status: "Running",
  category: "RUNNING",
  outcome: "FINISHED",
  ...over,
});

const race = (over: Partial<NRace> = {}): NRace => ({
  id: "r1",
  slug: "charlotte-speedway",
  name: "Charlotte Speedway",
  trackId: "tr1",
  trackName: "Charlotte Speedway",
  place: "Charlotte, NC",
  seasonId: "s1",
  year: 1949,
  round: 1,
  date: "1949-06-19",
  dateText: "June 19, 1949",
  scheduledLaps: 200,
  actualLaps: 200,
  shortenedReason: null,
  lengthMiles: 0.75,
  surface: "DIRT",
  marginLaps: 0,
  marginSeconds: 0.156,
  poleId: "p2",
  poleSpeed: 67.958,
  cautions: 2,
  entries: [entry(1, { start: 9, lapsLed: 120 }), entry(2, { start: 1, lapsLed: 80 }), entry(3), entry(4), entry(5), entry(6, { finish: 6, outcome: "DNF", laps: 49, status: "Accident", category: "ACCIDENT", start: 2 })],
  segments: [
    { personId: "p2", fromLap: 1, toLap: 80 },
    { personId: "p1", fromLap: 81, toLap: 200 },
  ],
  events: [
    { lap: 49, type: "COLLISION", classification: "CONTACT", personIds: ["p6", "p3"], reason: null, retired: ["p6"] },
    { lap: 49, type: "CAUTION", classification: "CAUTION", personIds: [], reason: "accident", retired: [] },
  ],
  ...over,
});

const standing = (n: number, position: number, points: number): NStanding => ({ personId: `p${n}`, slug: `driver-${n}`, name: `Driver${n} Last${n}`, last: `Last${n}`, position, points, wins: 0 });

const input = (over: Partial<NRaceInput> = {}): NRaceInput => ({
  race: race(),
  standings: [standing(1, 1, 101), standing(2, 2, 96)],
  previousLeaderId: null,
  firstWin: false,
  rivalries: [],
  headToHead: {},
  next: { name: "Daytona Beach and Road Course", trackName: "Daytona Beach and Road Course", dateText: "July 10, 1949" },
  lastOfSeason: false,
  ...over,
});

const text = (docs: { title: string; subtitle: string | null; sections: Record<string, string> }[]) => docs.map((d) => [d.title, d.subtitle, ...Object.values(d.sections)].join("\n")).join("\n");

describe("the newsroom: one race", () => {
  it("writes a recap and a race report from the facts", () => {
    const docs = raceDocs(input());
    expect(docs.map((d) => d.key)).toEqual(["recap:r1", "report:r1"]);
    const [recap, report] = docs;
    expect(recap!.kind).toBe("RACE_RECAP");
    expect(recap!.raceId).toBe("r1");
    expect(report!.kind).toBe("ARTICLE");
    expect(report!.category).toBe("RACE_REPORT");
    expect(report!.date).toBe("1949-06-19");
    expect(report!.sections.body).toContain("Driver1 Last1 won at Charlotte Speedway on June 19, 1949, 0.156 seconds ahead of Driver2 Last2.");
    expect(report!.sections.body).toContain("Driver2 Last2 started from the pole after a qualifying run of 67.958 mph; Last1 started ninth.");
    expect(report!.sections.body).toContain("Driver1 Last1 led a race-high 120 laps.");
    expect(report!.sections.body).toContain("Driver2 Last2 finished second");
    expect(report!.sections.body).toContain("Driver6 Last6, who started second, was out after 49 laps with an accident.");
    // Counts the archive keeps are live tokens, not typed numbers.
    expect(report!.sections.body).toContain("{{cautions race:1949/charlotte-speedway}}");
    expect(recap!.sections.keyMoments).toContain("Lap 49 — Caution for an accident.");
    expect(recap!.sections.keyMoments).toContain("Lap 81 — Driver1 Last1 takes the lead.");
    expect(recap!.sections.finalLaps).toContain("led the final 120 laps");
    expect(report!.relations).toEqual(expect.arrayContaining([{ raceId: "r1" }, { seasonId: "s1" }, { trackId: "tr1" }, { personId: "p1" }]));
  });

  it("never uses pronouns, motives or intent", () => {
    const all = text([
      ...raceDocs(input({ firstWin: true, previousLeaderId: "p2", rivalries: [{ aId: "p6", bId: "p3", type: "RIVALRY", startYear: 1949 }] })),
    ]);
    expect(all).not.toMatch(/\b(he|his|him|she|her|hers)\b/i);
    expect(all).not.toMatch(/deliberate|intentional|on purpose|retaliat|revenge|angry|furious|payback/i);
  });

  it("writes a first-win story only for a first win, and a points-lead story only when the lead changes", () => {
    expect(raceDocs(input()).some((d) => d.key.startsWith("firstwin:"))).toBe(false);
    expect(raceDocs(input({ firstWin: true })).some((d) => d.key === "firstwin:r1:p1")).toBe(true);
    expect(raceDocs(input({ previousLeaderId: "p1" })).some((d) => d.key.startsWith("pointslead:"))).toBe(false);
    const lead = raceDocs(input({ previousLeaderId: "p2" })).find((d) => d.key === "pointslead:r1")!;
    expect(lead.title).toBe("Driver1 Last1 Takes the Points Lead");
    // The season's last race goes to the champion story instead.
    expect(raceDocs(input({ previousLeaderId: "p2", lastOfSeason: true })).some((d) => d.key.startsWith("pointslead:"))).toBe(false);
  });

  it("writes about a rivalry only when an approved rivalry met on track", () => {
    const rv = { aId: "p6", bId: "p3", type: "RIVALRY", startYear: 1948 };
    const touched = raceDocs(input({ rivalries: [rv] })).find((d) => d.key.startsWith("rivalry:"))!;
    expect(touched.tags).toEqual(["rivalry"]);
    expect(touched.sections.body).toContain("whose rivalry has been on the record since 1948");
    expect(touched.sections.body).toContain("Last6 and Last3 made contact on lap 49, and Last6 was out of the race.");
    // No contact and not both in the top five: nothing to write.
    expect(raceDocs(input({ rivalries: [{ ...rv, aId: "p4", bId: "p6" }] })).some((d) => d.key.startsWith("rivalry:"))).toBe(false);
    // Both in the top five is a duel worth a story.
    expect(raceDocs(input({ rivalries: [{ ...rv, aId: "p1", bId: "p2" }] })).some((d) => d.key === "rivalry:r1:p1:p2")).toBe(true);
    // A driver who did not start is not a meeting.
    const r = race({ entries: race().entries.map((e) => (e.personId === "p3" ? { ...e, start: null, finish: null } : e)) });
    expect(raceDocs(input({ race: r, rivalries: [rv] })).some((d) => d.key.startsWith("rivalry:"))).toBe(false);
  });

  it("names brothers in full, and says when the leaders are level on points", () => {
    const r = race({ entries: [entry(1, { name: "Fonty Flock", last: "Flock", start: 3 }), entry(2, { name: "Bob Flock", last: "Flock", start: 1 }), entry(3)] });
    const docs = raceDocs(input({ race: r, standings: [standing(1, 1, 100), standing(2, 2, 100)] }));
    const all = text(docs);
    expect(all).toContain("Fonty Flock started third");
    expect(all).not.toMatch(/(?<!Fonty )Flock started third/);
    expect(all).toContain("level on points with Driver2 Last2");
  });

  it("writes nothing for a race without a winner", () => {
    expect(raceDocs(input({ race: race({ entries: [] }) }))).toEqual([]);
  });

  it("counts in words", () => {
    expect(ordinalWord(1)).toBe("first");
    expect(ordinalWord(20)).toBe("20th");
    expect(ordinalWord(22)).toBe("22nd");
  });
});

describe("the newsroom: the season", () => {
  const races = [race(), race({ id: "r2", slug: "daytona", name: "Daytona Beach and Road Course", trackName: "Daytona Beach and Road Course", date: "1949-07-10", dateText: "July 10, 1949", marginSeconds: 0.004 })];
  const season = {
    year: 1949,
    seasonId: "s1",
    complete: true,
    races: races.map((r) => ({ race: r, winnerId: "p1", winnerName: "Driver1 Last1" })),
    rounds: [
      { round: 1, leaderId: "p2", leaderName: "Driver2 Last2" },
      { round: 2, leaderId: "p1", leaderName: "Driver1 Last1" },
    ],
    final: [standing(1, 1, 201), standing(2, 2, 190), standing(3, 3, 150)],
    rivalries: [],
    people: { p1: { name: "Driver1 Last1", slug: "driver-1" }, p2: { name: "Driver2 Last2", slug: "driver-2" } },
  };

  it("writes the season recap and the champion's story when the season is complete", () => {
    const docs = seasonDocs(season);
    expect(docs.map((d) => d.key)).toEqual(["season:s1", "champion:s1"]);
    const recap = docs[0]!;
    expect(recap.kind).toBe("SEASON_SUMMARY");
    expect(recap.sections.overview).toContain("Driver1 Last1 won the championship with 201 points, 11 ahead of Driver2 Last2.");
    expect(recap.sections.championshipBattle).toContain("Driver2 Last2 led the standings after round 1. Driver1 Last1 took over after round 2.");
    expect(recap.sections.champion).toContain("{{wins driver:driver-1 season:1949}}");
    expect(recap.sections.memorableRaces).toContain("decided by 0.004 seconds");
    expect(docs[1]!.title).toBe("Driver1 Last1 Wins the 1949 Championship");
  });

  it("names no champion while the season is not complete", () => {
    const docs = seasonDocs({ ...season, complete: false });
    expect(docs.map((d) => d.key)).toEqual(["season:s1"]);
    expect(text(docs)).not.toMatch(/won the championship|champion\b/i);
  });
});

describe("the newsroom: a fatal accident", () => {
  const fatalRace = race({
    entries: [entry(1, { start: 9, lapsLed: 120 }), entry(2, { start: 1, lapsLed: 80 }), entry(3), entry(4), entry(5), entry(6, { finish: 6, outcome: "DNF", laps: 49, status: "Fatal accident", category: "ACCIDENT", start: 2, fatal: true })],
    events: [
      { lap: 49, type: "COLLISION", classification: "CONTACT", personIds: ["p6", "p3"], reason: null, retired: ["p6"] },
      { lap: 49, type: "FATALITY", classification: "SAFETY", personIds: ["p6"], reason: null, retired: [] },
      { lap: 49, type: "CAUTION", classification: "CAUTION", personIds: [], reason: "accident", retired: [] },
    ],
  });

  it("reports the death plainly in the race report and recap, and writes a separate notice", () => {
    const docs = raceDocs(input({ race: fatalRace, rivalries: [{ aId: "p6", bId: "p3", type: "RIVALRY", startYear: 1948 }] }));
    const report = docs.find((d) => d.key === "report:r1")!;
    expect(report.sections.body).toContain("Driver6 Last6, driver of the No. 6 Hudson, was fatally injured in an accident on lap 49.");
    expect(report.sections.body).not.toContain("was out after 49 laps");
    const recap = docs.find((d) => d.key === "recap:r1")!;
    expect(recap.sections.keyMoments).toContain("Lap 49 — Driver6 Last6 was fatally injured.");
    const notice = docs.find((d) => d.key === "death:r1:p6")!;
    expect(notice.title).toBe("Driver6 Last6 Dies After Accident at Charlotte Speedway");
    expect(notice.category).toBe("DRIVER_NEWS");
    expect(notice.sections.body).toContain("Driver6 Last6 died after an accident on lap 49 of the race at Charlotte Speedway on June 19, 1949.");
    expect(notice.sections.body).toContain("{{starts driver:driver-6}}");
    // No rivalry story about a driver who was killed.
    expect(docs.some((d) => d.key.startsWith("rivalry:"))).toBe(false);
    expect(text(docs)).not.toMatch(/\b(he|his|him|she|her)\b|deliberate|intentional|tragic hero|brave/i);
  });

  it("writes no notice when nobody died", () => {
    expect(raceDocs(input()).some((d) => d.key.startsWith("death:"))).toBe(false);
  });
});

describe("the newsroom: the Grand National series", () => {
  const gn = race({ series: "grand-national", year: 1985, date: null, dateText: null });
  it("names the series, counts its own statistics and links its own race page", () => {
    const docs = raceDocs(input({ race: gn, firstWin: true, previousLeaderId: "p2" }));
    const t = text(docs);
    expect(t).toContain("race:1985/charlotte-speedway series:grand-national");
    expect(t).not.toMatch(/premier/i);
    expect(t).toMatch(/Grand National championship/);
    // Every driver statistic is limited to the series.
    for (const m of t.matchAll(/\{\{[a-z0-9]+ driver:[^}]*\}\}/g)) expect(m[0]).toContain("series:grand-national");
    expect(docs.filter((d) => d.slugHint).every((d) => d.slugHint!.startsWith("1985-grand-national"))).toBe(true);
  });
  it("leaves the date out when the day is not known", () => {
    const docs = raceDocs(input({ race: { ...gn, newsDate: "1949-07-09" } }));
    // News needs a dateline: a day by which the race had been run.
    expect(docs.map((d) => [d.kind, d.date])).toEqual(docs.map((d) => [d.kind, d.kind === "RACE_RECAP" ? null : "1949-07-09"]));
    expect(text(docs)).not.toMatch(/June 19|null/);
  });
  it("names the title in the season recap, which does not collide with the Cup one", () => {
    const s = { year: 1985, seasonId: "s2", complete: true, races: [{ race: gn, winnerId: "p1", winnerName: "Driver1 Last1" }], rounds: [], final: [standing(1, 1, 101), standing(2, 2, 96)], rivalries: [], people: { p1: { name: "Driver1 Last1", slug: "driver-1" }, p2: { name: "Driver2 Last2", slug: "driver-2" } } };
    const mine = seasonDocs({ ...s, series: "grand-national" });
    expect(mine.map((d) => d.title)).toEqual(["The 1985 Grand National season", "Driver1 Last1 Wins the 1985 Grand National Championship"]);
    expect(text(mine)).not.toMatch(/premier/i);
    expect(mine[1]!.slugHint).not.toBe(seasonDocs(s)[1]!.slugHint);
  });
});
