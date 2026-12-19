import { describe, expect, it } from "vitest";
import { checkContinuity, type World, type WRace } from "./continuity";
import { seasonProgress, type YearFacts } from "./stages";
import { formatYearList, parseYearList } from "@/lib/validation/entities";
import { planStandingsSchema, researchSchema } from "@/lib/validation/canon";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

function world(over: Partial<World> = {}): World {
  const race = (id: string, year: number, seq: number, date: string | null, extra: Partial<WRace> = {}): WRace => ({
    id,
    year,
    name: `Race ${id}`,
    sequence: seq,
    date: date ? d(date) : null,
    datePrecision: date ? "DAY" : "UNKNOWN",
    status: "COMPLETED",
    resultsState: "PUBLISHED",
    countsForPoints: true,
    trackId: "t1",
    layoutId: null,
    hasQualifying: true,
    ...extra,
  });
  return {
    cutoff: d("1992-02-01"),
    people: [
      { id: "p1", name: "Ace Driver", birthDate: d("1925-05-01"), birthYearOnly: false, deathDate: null, deathYearOnly: false, debutYear: 1949, retirementYears: [], comebackYears: [] },
      { id: "p2", name: "Second Man", birthDate: d("1920-01-01"), birthYearOnly: true, deathDate: null, deathYearOnly: false, debutYear: null, retirementYears: [], comebackYears: [] },
    ],
    teams: [{ id: "tm1", name: "Ace Racing", foundedYear: 1949, closedYear: null, ownerships: [] }],
    tracks: [{ id: "t1", name: "Old Oval", openedYear: 1940, closedYear: null }],
    layouts: [],
    makes: [{ id: "m1", name: "Hudson", firstYear: 1949, lastYear: 1955 }],
    models: [],
    seasons: [
      { id: "s49", year: 1949, driverPointsSystemId: "ps1", scheduledRaceCount: 2, canonStatus: "HISTORICAL" },
      { id: "s50", year: 1950, driverPointsSystemId: "ps1", scheduledRaceCount: 1, canonStatus: "HISTORICAL" },
    ],
    races: [race("r1", 1949, 1, "1949-06-19"), race("r2", 1949, 2, "1949-07-10"), race("r3", 1950, 1, "1950-05-01")],
    entries: [
      { raceId: "r1", driverId: "p1", teamId: "tm1", manufacturerId: "m1", carModelId: null, isStart: true },
      { raceId: "r1", driverId: "p2", teamId: null, manufacturerId: "m1", carModelId: null, isStart: true },
      { raceId: "r2", driverId: "p1", teamId: "tm1", manufacturerId: "m1", carModelId: null, isStart: true },
      { raceId: "r3", driverId: "p1", teamId: "tm1", manufacturerId: "m1", carModelId: null, isStart: true },
    ],
    finals: [
      { year: 1949, position: 1, driverId: "p1" },
      { year: 1949, position: 2, driverId: "p2" },
    ],
    plans: [],
    divergences: [],
    content: [],
    pointsSystemNames: new Map([["ps1", "Original"], ["ps2", "Revised"]]),
    ...over,
  };
}

const codes = (w: World, opts = {}) => checkContinuity(w, opts).findings.map((f) => f.code);

describe("continuity checker", () => {
  it("finds nothing wrong in a consistent world", () => {
    const r = checkContinuity(world());
    expect(r.counts.errors).toBe(0);
    expect(r.counts.warnings).toBe(0);
  });

  it("catches careers outside a driver's life and established debut", () => {
    const w = world();
    w.people[0]!.birthDate = d("1949-07-01");
    expect(codes(w)).toContain("DRIVER_BEFORE_BIRTH"); // race r1 on 1949-06-19 precedes the birth
    const w2 = world();
    w2.people[0]!.deathDate = d("1949-07-01");
    expect(codes(w2)).toContain("DRIVER_AFTER_DEATH"); // r2 (July 10) and r3
    const w3 = world();
    w3.people[0]!.debutYear = 1950;
    expect(codes(w3)).toContain("START_BEFORE_DEBUT");
    const w4 = world();
    w4.people[1]!.debutYear = 1950; // has a 1949 start but debut says 1950
    w4.people[0]!.debutYear = 1950;
    const f = checkContinuity(w4).findings.filter((x) => x.code === "START_BEFORE_DEBUT");
    expect(f.map((x) => x.year)).toEqual([1949, 1949]);
  });

  it("warns about a start after retirement unless a comeback is recorded", () => {
    const w = world();
    w.people[0]!.retirementYears = [1949];
    expect(codes(w)).toContain("START_AFTER_RETIREMENT");
    w.people[0]!.comebackYears = [1950];
    expect(codes(w)).not.toContain("START_AFTER_RETIREMENT");
  });

  it("reports a debut season with no start once that season is fully published", () => {
    const w = world();
    w.people[1]!.debutYear = 1950;
    expect(codes(w)).toContain("DEBUT_NOT_IN_RECORDS");
    w.races[2]!.resultsState = "DRAFT";
    expect(codes(w)).not.toContain("DEBUT_NOT_IN_RECORDS");
  });

  it("checks teams, ownership, manufacturers, models, tracks and layouts against their years", () => {
    const w = world();
    w.teams[0]!.foundedYear = 1950;
    w.makes[0]!.firstYear = 1950;
    w.tracks[0]!.openedYear = 1950;
    const c = codes(w);
    expect(c).toContain("TEAM_BEFORE_FOUNDED");
    expect(c).toContain("MAKE_OUTSIDE_PARTICIPATION");
    expect(c).toContain("TRACK_BEFORE_OPEN");

    const w2 = world();
    w2.teams[0]!.closedYear = 1949;
    w2.tracks[0]!.closedYear = 1949;
    w2.makes[0]!.lastYear = 1949;
    w2.teams[0]!.ownerships = [{ personId: "p2", startYear: 1949, endYear: 1949 }];
    const c2 = codes(w2);
    expect(c2).toEqual(expect.arrayContaining(["TEAM_AFTER_CLOSED", "TRACK_AFTER_CLOSE", "MAKE_OUTSIDE_PARTICIPATION", "TEAM_OWNERSHIP_GAP"]));

    const w3 = world({ layouts: [{ id: "l1", trackId: "t1", name: "Dirt mile", validFrom: 1950, validTo: null }, { id: "l2", trackId: "tX", name: "Other", validFrom: null, validTo: null }] });
    w3.races[0]!.layoutId = "l1";
    w3.races[1]!.layoutId = "l2";
    expect(codes(w3)).toEqual(expect.arrayContaining(["LAYOUT_OUT_OF_RANGE", "LAYOUT_WRONG_TRACK"]));

    const w4 = world({ models: [{ id: "cm", manufacturerId: "mX", name: "Hornet", firstYear: 1951, lastYear: null }] });
    w4.entries[0]!.carModelId = "cm";
    expect(codes(w4)).toEqual(expect.arrayContaining(["MODEL_WRONG_MAKE", "MODEL_OUT_OF_RANGE"]));
  });

  it("only notes a manufacturer whose participation is not established", () => {
    const w = world();
    w.makes[0]!.firstYear = null;
    w.makes[0]!.lastYear = null;
    const f = checkContinuity(w).findings.filter((x) => x.code === "MAKE_NOT_ESTABLISHED");
    expect(f).toHaveLength(1);
    expect(f[0]!.level).toBe("info");
  });

  it("compares the calculated champion and runner-up with approved canon only", () => {
    const plan = { id: "pl", year: 1949, status: "DRAFT" as const, plannedRaceCount: 2, pointsSystemId: "ps1", standings: [{ position: 1, personId: "p2" }, { position: 2, personId: "p1" }] };
    expect(codes(world({ plans: [plan] }))).not.toContain("CHAMPION_MISMATCH");
    const c = codes(world({ plans: [{ ...plan, status: "APPROVED" }] }));
    expect(c).toContain("CHAMPION_MISMATCH");
    expect(c).toContain("RUNNER_UP_MISMATCH");
    expect(codes(world({ plans: [{ ...plan, status: "APPROVED", standings: [{ position: 1, personId: "p1" }, { position: 2, personId: "p2" }] }] }))).toEqual(
      expect.not.arrayContaining(["CHAMPION_MISMATCH", "RUNNER_UP_MISMATCH"]),
    );
  });

  it("flags a championship tied after every tiebreaker as an error (no shared titles)", () => {
    expect(codes(world())).not.toContain("TITLE_TIED");
    const d = checkContinuity(world({ finals: [{ year: 1949, position: 1, driverId: "p1" }, { year: 1949, position: 1, driverId: "p2" }] })).findings.filter((f) => f.code === "TITLE_TIED");
    expect(d).toHaveLength(1);
    expect(d[0]!.level).toBe("error");
    expect(d[0]!.refs.map((r) => r.id).sort()).toEqual(["p1", "p2"]);
    const o = checkContinuity(
      world({
        finals: [
          { year: 1949, position: 1, driverId: "p1" },
          { year: 1949, position: 1, driverId: null, championship: "OWNER", teamId: "tm1", carNumber: "22" },
          { year: 1949, position: 1, driverId: null, championship: "OWNER", teamId: "tm1", carNumber: "7" },
        ],
      }),
    ).findings.filter((f) => f.code === "TITLE_TIED");
    expect(o).toHaveLength(1);
    expect(o[0]!.message).toContain("owner championship");
    expect(o[0]!.message).toContain("Ace Racing #22");
  });

  it("refuses a planned driver who could not race that season, and a champion with no starts", () => {
    const w = world({ plans: [{ id: "pl", year: 1949, status: "APPROVED", plannedRaceCount: null, pointsSystemId: null, standings: [{ position: 1, personId: "p3" }] }] });
    w.people.push({ id: "p3", name: "Young Gun", birthDate: d("1955-01-01"), birthYearOnly: false, deathDate: null, deathYearOnly: false, debutYear: null, retirementYears: [], comebackYears: [] });
    const c = codes(w);
    expect(c).toContain("PLANNED_DRIVER_INELIGIBLE");
    expect(c).toContain("PLANNED_CHAMPION_NO_STARTS");
  });

  it("checks race counts, dates, order, the archive cutoff and double-booked drivers", () => {
    const w = world();
    w.seasons[0]!.scheduledRaceCount = 3;
    w.races[1]!.date = d("1949-06-01"); // sequence 2 before sequence 1
    w.races.push({ ...w.races[2]!, id: "r4", sequence: 2, date: d("1992-03-01"), year: 1950 });
    w.races.push({ ...w.races[2]!, id: "r5", sequence: 3, date: d("1951-01-01"), year: 1950 });
    w.races.push({ ...w.races[2]!, id: "r6", sequence: 4, date: null, datePrecision: "UNKNOWN", year: 1950 });
    w.races.push({ ...w.races[0]!, id: "r7", sequence: 3, name: "Twin" }); // same day as r1
    w.entries.push({ raceId: "r7", driverId: "p1", teamId: null, manufacturerId: null, carModelId: null, isStart: true });
    const c = codes(w);
    expect(c).toEqual(expect.arrayContaining(["RACE_COUNT_MISMATCH", "RACE_ORDER", "RACE_AFTER_CUTOFF", "RACE_DATE_WRONG_YEAR", "RACE_NO_DATE", "DRIVER_DOUBLE_BOOKED"]));
  });

  it("notes points-system changes and missing systems", () => {
    const w = world();
    w.seasons[1]!.driverPointsSystemId = "ps2";
    expect(checkContinuity(w).findings.find((f) => f.code === "POINTS_SYSTEM_CHANGE")?.message).toContain("Original → Revised");
    w.seasons[1]!.driverPointsSystemId = null;
    expect(codes(w)).toContain("NO_POINTS_SYSTEM");
  });

  it("treats unknown as unknown: missing qualifying and unpublished results are information, not errors", () => {
    const w = world();
    w.races[0]!.hasQualifying = false;
    w.races[1]!.resultsState = "DRAFT";
    const f = checkContinuity(w).findings.filter((x) => x.code === "QUALIFYING_MISSING" || x.code === "RESULTS_UNPUBLISHED");
    expect(f.map((x) => x.level)).toEqual(["info", "info"]);
  });

  it("reports proposed decisions and texts needing review", () => {
    const w = world({
      divergences: [
        { id: "dv", title: "Hudson stays", year: 1949, affectedYears: [1950, 1951], decision: "PROPOSED" },
        { id: "dv2", title: "Approved", year: 1949, affectedYears: [], decision: "APPROVED" },
      ],
      content: [{ id: "c1", title: "Old recap", year: 1949, needsReview: true }],
    });
    const f = checkContinuity(w).findings;
    expect(f.filter((x) => x.code === "PROPOSED_DIVERGENCE").map((x) => x.year)).toEqual([1949, 1950, 1951]);
    expect(f.some((x) => x.code === "CONTENT_NEEDS_REVIEW")).toBe(true);
  });

  it("scopes by year and marks excepted findings with stable keys", () => {
    const w = world();
    w.teams[0]!.foundedYear = 1950;
    const all = checkContinuity(w);
    const key = all.findings.find((f) => f.code === "TEAM_BEFORE_FOUNDED")!.key;
    expect(key).toBe("TEAM_BEFORE_FOUNDED:1949:tm1");
    expect(checkContinuity(w, { yearFrom: 1950, yearTo: 1950 }).findings.some((f) => f.code === "TEAM_BEFORE_FOUNDED")).toBe(false);
    const ex = checkContinuity(w, { exceptions: new Set([key]) });
    expect(ex.findings.find((f) => f.key === key)!.excepted).toBe(true);
    expect(ex.counts.errors).toBe(all.counts.errors - 1);
    expect(ex.counts.excepted).toBe(1);
  });

  it("never mutates the world it checks", () => {
    const w = world();
    w.teams[0]!.foundedYear = 1950;
    const before = JSON.stringify(w, (_k, v) => (v instanceof Map ? [...v] : v));
    checkContinuity(w);
    expect(JSON.stringify(w, (_k, v) => (v instanceof Map ? [...v] : v))).toBe(before);
  });
});

function facts(over: Partial<YearFacts> = {}): YearFacts {
  return {
    year: 1949,
    plan: null,
    research: 0,
    season: null,
    races: { total: 0, cancelled: 0, points: 0, dated: 0, published: 0, draft: 0, withQualifying: 0, withRaceDay: 0 },
    entries: { total: 0, withoutDriver: 0, withoutTeam: 0, withoutMake: 0 },
    calcChampionId: null,
    calcRunnerUpId: null,
    hasFinalStandings: false,
    statsVerified: true,
    summaryPublished: false,
    recapsPublished: 0,
    textsNeedingReview: 0,
    continuity: null,
    lastDataChange: null,
    ...over,
  };
}

const approvedPlan = { status: "APPROVED" as const, championId: "p1", runnerUpId: "p2", standingsCount: 2, itemCount: 0, plannedRaceCount: 8, pointsSystemId: "ps", completedAt: null };
const fullSeason: Partial<YearFacts> = {
  plan: approvedPlan,
  season: { id: "s", isLocked: false, status: "COMPLETE", driverPointsSystemId: "ps", scheduledRaceCount: 8 },
  races: { total: 8, cancelled: 0, points: 8, dated: 8, published: 8, draft: 0, withQualifying: 3, withRaceDay: 0 },
  entries: { total: 200, withoutDriver: 0, withoutTeam: 40, withoutMake: 3 },
  calcChampionId: "p1",
  calcRunnerUpId: "p2",
  hasFinalStandings: true,
  summaryPublished: true,
  recapsPublished: 8,
  continuity: { ranAt: d("1991-01-02"), errors: 0, warnings: 2 },
  lastDataChange: d("1991-01-01"),
};

describe("alternate-history records and storylines", () => {
  it("requires an approved decision for every invented or altered record", () => {
    const w = world({
      people: [
        ...world().people,
        { id: "p3", name: "Made Up", canonStatus: "INVENTED", explained: false, birthDate: null, birthYearOnly: true, deathDate: null, deathYearOnly: false, debutYear: null, retirementYears: [], comebackYears: [] },
        { id: "p4", name: "Explained", canonStatus: "INVENTED", explained: true, birthDate: null, birthYearOnly: true, deathDate: null, deathYearOnly: false, debutYear: null, retirementYears: [], comebackYears: [] },
      ],
      teams: [{ id: "tm1", name: "Ace Racing", canonStatus: "ALTERED", explained: false, foundedYear: 1949, closedYear: null, ownerships: [] }],
    });
    const f = checkContinuity(w).findings;
    expect(f.filter((x) => x.code === "INVENTED_UNEXPLAINED").map((x) => x.refs[0]!.id)).toEqual(["p3"]);
    expect(f.find((x) => x.code === "ALTERED_UNEXPLAINED")?.refs[0]!.id).toBe("tm1");
    expect(f.find((x) => x.code === "INVENTED_UNEXPLAINED")?.level).toBe("error");
    // Historical and unreviewed records need no explanation.
    expect(codes(world())).not.toContain("INVENTED_UNEXPLAINED");
  });

  it("points out an open storyline the next season's plan does not address, without writing it", () => {
    const plan = (id: string, year: number, storylineIds: string[] = []) => ({ id, year, status: "DRAFT" as const, plannedRaceCount: null, pointsSystemId: null, standings: [], storylineIds });
    const st = { id: "st1", title: "Byron vs the Flocks", decision: "APPROVED" as const, startYear: 1949, endYear: null, beatYears: [1949] };
    // No 1950 plan yet: nothing to say.
    expect(codes(world({ storylines: [st] }))).not.toContain("STORYLINE_NOT_CARRIED");
    // A 1950 plan that ignores it.
    const w = world({ storylines: [st], plans: [plan("pl50", 1950)] });
    const f = checkContinuity(w).findings.find((x) => x.code === "STORYLINE_NOT_CARRIED")!;
    expect(f.year).toBe(1950);
    expect(f.key).toBe("STORYLINE_NOT_CARRIED:1950:st1");
    // Addressed by the plan, by a 1950 beat, or closed: no finding.
    expect(codes(world({ storylines: [st], plans: [plan("pl50", 1950, ["st1"])] }))).not.toContain("STORYLINE_NOT_CARRIED");
    expect(codes(world({ storylines: [{ ...st, beatYears: [1949, 1950] }], plans: [plan("pl50", 1950)] }))).not.toContain("STORYLINE_NOT_CARRIED");
    expect(codes(world({ storylines: [{ ...st, endYear: 1949 }], plans: [plan("pl50", 1950)] }))).not.toContain("STORYLINE_NOT_CARRIED");
    // Proposed storylines used in a season are flagged; rejected ones are ignored.
    expect(codes(world({ storylines: [{ ...st, decision: "PROPOSED" }] }))).toContain("PROPOSED_STORYLINE");
    expect(codes(world({ storylines: [{ ...st, decision: "REJECTED" }], plans: [plan("pl50", 1950)] }))).toEqual(codes(world({ plans: [plan("pl50", 1950)] })));
  });
});

describe("season stages (computed from records)", () => {
  it("moves through the stages as the records fill in", () => {
    expect(seasonProgress(facts()).stage).toBe("NOT_STARTED");
    expect(seasonProgress(facts({ research: 2 })).stage).toBe("RESEARCHING");
    const draft = { ...approvedPlan, status: "DRAFT" as const };
    expect(seasonProgress(facts({ plan: { ...draft, standingsCount: 0, itemCount: 0, championId: null, runnerUpId: null } })).stage).toBe("RESEARCHING");
    expect(seasonProgress(facts({ plan: draft })).stage).toBe("CANON_PLANNING");
    expect(seasonProgress(facts({ plan: approvedPlan })).stage).toBe("DATA_ENTRY");
    expect(seasonProgress(facts({ ...fullSeason, calcChampionId: "p2" })).stage).toBe("VERIFICATION");
    expect(seasonProgress(facts({ ...fullSeason, summaryPublished: false })).stage).toBe("EDITORIAL");
    expect(seasonProgress(facts({ ...fullSeason, plan: { ...approvedPlan, completedAt: d("1991-02-01") } })).stage).toBe("COMPLETE");
  });

  it("is ready for approval only when every required step is done; unknown qualifying and race-day details do not block", () => {
    const p = seasonProgress(facts(fullSeason));
    expect(p.readyForApproval).toBe(true);
    expect(p.steps.find((s) => s.key === "qualifying")!.state).toBe("partial");
    expect(p.steps.find((s) => s.key === "raceDay")!.state).toBe("todo");
  });

  it("blocks approval on a champion conflict, unverified statistics or a stale continuity check", () => {
    const conflict = seasonProgress(facts({ ...fullSeason, calcChampionId: "p2" }));
    expect(conflict.steps.find((s) => s.key === "champion")!.state).toBe("blocked");
    expect(conflict.blockers).toContain("Champion verified");
    expect(seasonProgress(facts({ ...fullSeason, statsVerified: false })).blockers).toContain("Standings verified");
    const stale = seasonProgress(facts({ ...fullSeason, lastDataChange: d("1991-03-01") }));
    expect(stale.steps.find((s) => s.key === "continuity")!.state).toBe("partial");
    expect(stale.readyForApproval).toBe(false);
    const errs = seasonProgress(facts({ ...fullSeason, continuity: { ranAt: d("1991-01-02"), errors: 1, warnings: 0 } }));
    expect(errs.steps.find((s) => s.key === "continuity")!.state).toBe("blocked");
  });

  it("requires a schedule matching the canon and a credited title", () => {
    expect(seasonProgress(facts({ ...fullSeason, races: { ...fullSeason.races!, points: 7 } })).blockers).toContain("Schedule");
    expect(seasonProgress(facts({ ...fullSeason, season: { ...fullSeason.season!, status: "IN_PROGRESS" } })).blockers).toContain("Champion verified");
    expect(seasonProgress(facts({ ...fullSeason, entries: { ...fullSeason.entries!, withoutDriver: 1 } })).blockers).toContain("Drivers, teams, makes, tracks");
  });
});

describe("canon validation", () => {
  it("parses and formats affected-year lists", () => {
    expect(parseYearList("1951, 1953-1955;1949")).toEqual([1949, 1951, 1953, 1954, 1955]);
    expect(parseYearList("")).toEqual([]);
    expect(typeof parseYearList("51")).toBe("string");
    expect(typeof parseYearList("1955-1950")).toBe("string");
    expect(formatYearList([1955, 1949, 1951, 1953, 1954])).toBe("1949, 1951, 1953-1955");
  });

  it("keeps planned positions unknown rather than compacting them, and refuses duplicates", () => {
    expect(planStandingsSchema.parse({ pos1: "a", pos2: "", pos3: "b" })).toEqual([{ position: 1, personId: "a" }, { position: 3, personId: "b" }]);
    expect(planStandingsSchema.safeParse({ pos1: "a", pos2: "a" }).success).toBe(false);
  });

  it("will not let a research note claim to be a verified source", () => {
    const base = { kind: "NOTE", title: "Hunch", confidence: "VERIFIED", published: "" };
    expect(researchSchema.safeParse(base).success).toBe(false);
    expect(researchSchema.safeParse({ ...base, confidence: "UNVERIFIED" }).success).toBe(true);
    expect(researchSchema.safeParse({ ...base, kind: "SOURCE", confidence: "VERIFIED", url: "javascript:alert(1)" }).success).toBe(false);
  });
});
