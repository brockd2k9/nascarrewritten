import { describe, expect, it } from "vitest";
import { computeAll } from "./engine";
import { lineKey } from "./lines";
import { analyzeRace } from "./race";
import { SIMPLE_TABLE, LATFORD_LIKE, adjustment, entries, input, nonStarter, race, season } from "./test-fixtures";
import type { EngineOutput, Scope, Subject } from "./types";
import { NASCAR_REWRITTEN_POINTS } from "./presets";
import { TITLE_TIE } from "./standings";

/**
 * Hand-verified fixtures. Every expected number below was worked out by hand
 * from the fixture data (the arithmetic is in the comments). Placeholder
 * names only — this is test data, not NASCAR Rewritten history.
 */

const line = (o: EngineOutput, scope: Scope, subject: Subject, id: string, seasonId: string | null = null, trackId: string | null = null) => {
  const l = o.statLines.find((x) => x.key === lineKey(scope, subject, id, seasonId, trackId));
  if (!l) throw new Error(`no line ${scope} ${subject} ${id}`);
  return l;
};
const finalStandings = (o: EngineOutput, seasonId: string, championship: "DRIVER" | "OWNER" = "DRIVER") =>
  o.standings.filter((s) => s.seasonId === seasonId && s.championship === championship && s.isFinal).sort((a, b) => a.position - b.position || a.subjectKey.localeCompare(b.subjectKey));
const entryStat = (o: EngineOutput, id: string) => o.entryStats.find((e) => e.entryId === id)!;
const raceStat = (o: EngineOutput, id: string) => o.raceStats.find((r) => r.raceId === id)!;
const records = (o: EngineOutput, key: string, f: { trackId?: string | null; layoutId?: string | null; period?: string } = {}) =>
  o.records.filter((r) => r.recordKey === key && r.trackId === (f.trackId ?? null) && r.layoutId === (f.layoutId ?? null) && r.period === (f.period ?? "ALL"));

const S = season("s1", 1970);

describe("1. multiple wins", () => {
  // a: 1st, 1st, 2nd   b: 2nd, 2nd, 1st   c: 3rd x3
  const o = computeAll(
    input([S], [race("r1", "s1", 1), race("r2", "s1", 2), race("r3", "s1", 3)], [
      ...entries("r1", ["a", "b", "c"]),
      ...entries("r2", ["a", "b", "c"]),
      ...entries("r3", ["b", "a", "c"]),
    ]),
  );
  it("counts wins, top 5s, average finish and percentages", () => {
    const a = line(o, "CAREER", "DRIVER", "a");
    expect(a.starts).toBe(3);
    expect(a.wins).toBe(2);
    expect(a.top5).toBe(3);
    expect(a.avgFinish).toBe(1.33); // (1+1+2)/3
    expect(a.winPct).toBe(66.67);
    expect(a.longestWinStreak).toBe(2);
    expect(a.extra.firstWinRaceId).toBe("r1");
    expect(a.extra.lastWinRaceId).toBe("r2");
  });
  it("standings: a 10+10+8=28, b 8+8+10=26, c 18", () => {
    const f = finalStandings(o, "s1");
    expect(f.map((r) => [r.subjectKey, r.points, r.position])).toEqual([["a", 28, 1], ["b", 26, 2], ["c", 18, 3]]);
    expect(f[1]!.behind).toBe(2);
  });
});

describe("2. team change", () => {
  const o = computeAll(
    input([S], [race("r1", "s1", 1), race("r2", "s1", 2)], [
      ...entries("r1", ["a", "b"], { a: { teamId: "team-1", carNumber: "7" } }),
      ...entries("r2", ["b", "a"], { a: { teamId: "team-2", carNumber: "7" } }),
    ]),
  );
  it("driver career spans both teams; each team gets only its own starts", () => {
    expect(line(o, "CAREER", "DRIVER", "a").starts).toBe(2);
    expect(line(o, "CAREER", "TEAM", "team-1").wins).toBe(1);
    expect(line(o, "CAREER", "TEAM", "team-2").wins).toBe(0);
    expect(line(o, "CAREER", "TEAM", "team-2").starts).toBe(1);
  });
  it("owner points stay with the car (team + number), not the driver", () => {
    const owners = finalStandings(o, "s1", "OWNER");
    // team-b#b: 8+10 = 18; team-1#7: 10; team-2#7: 8
    expect(owners.map((r) => [r.subjectKey, r.points])).toEqual([["team-b#b", 18], ["team-1#7", 10], ["team-2#7", 8]]);
  });
});

describe("3. points tie and tiebreakers", () => {
  it("a tie for the title is flagged and awards no championship until the administrator rules (S1)", () => {
    // a 10+8 = 18 (1 win, 1 second); b 8+10 = 18 (1 win, 1 second) → tied after all tiebreakers
    const o = computeAll(input([S], [race("r1", "s1", 1), race("r2", "s1", 2)], [...entries("r1", ["a", "b"]), ...entries("r2", ["b", "a"])]));
    const f = finalStandings(o, "s1");
    expect(f.map((r) => [r.subjectKey, r.points, r.position, r.tied])).toEqual([["a", 18, 1, true], ["b", 18, 1, true]]);
    expect(f[0]!.tiebreak).toBe(TITLE_TIE);
    expect(line(o, "CAREER", "DRIVER", "a").championships).toBe(0);
    expect(line(o, "SEASON", "DRIVER", "a", "s1").championships).toBeNull();
  });
  it("a tie below first that survives every tiebreaker is shared", () => {
    // c: 3rd (6) + 4th (4) = 10; d: 4th (4) + 3rd (6) = 10 → same wins, countback, poles.
    const o = computeAll(input([S], [race("r1", "s1", 1), race("r2", "s1", 2)], [...entries("r1", ["a", "b", "c", "d"]), ...entries("r2", ["a", "b", "d", "c"])]));
    const f = finalStandings(o, "s1");
    expect(f.map((r) => [r.subjectKey, r.position, r.tied])).toEqual([["a", 1, false], ["b", 2, false], ["c", 3, true], ["d", 3, true]]);
    expect(f[2]!.tiebreak).toBe("Tied after all tiebreakers");
  });
  it("most wins breaks a tie on points", () => {
    // a: 1st (10) + 3rd (6) = 16, 1 win.  b: 2nd + 2nd = 16, 0 wins.  c 6, d 10.
    const o = computeAll(
      input([S], [race("r1", "s1", 1), race("r2", "s1", 2)], [...entries("r1", ["a", "b", "c"]), ...entries("r2", ["d", "b", "a"])]),
    );
    const f = finalStandings(o, "s1");
    const a = f.find((r) => r.subjectKey === "a")!;
    const b = f.find((r) => r.subjectKey === "b")!;
    expect([a.points, b.points]).toEqual([16, 16]);
    expect(a.position).toBeLessThan(b.position);
    expect(a.tiebreak).toBe("Tie on points broken by: Most wins");
  });
  it("a configured tiebreaker (most laps led) is honoured", () => {
    const rules = { ...SIMPLE_TABLE, tiebreakers: ["MOST_LAPS_LED" as const] };
    const o = computeAll(
      input([season("s1", 1970, rules)], [race("r1", "s1", 1), race("r2", "s1", 2)], [
        ...entries("r1", ["a", "b"], { a: { lapsLed: 10 }, b: { lapsLed: 90 } }),
        ...entries("r2", ["b", "a"], { a: { lapsLed: 50 }, b: { lapsLed: 50 } }),
      ]),
    );
    // both 18; laps led a 60, b 140 → b first
    expect(finalStandings(o, "s1").map((r) => r.subjectKey)).toEqual(["b", "a"]);
  });
});

describe("4. different points systems", () => {
  const bands = {
    components: [
      {
        type: "DISTANCE_BANDS" as const,
        basis: "SCHEDULED" as const,
        bands: [
          { minMiles: 0, maxMiles: 249.99, positions: [100, 80], beyondTable: 0 },
          { minMiles: 250, maxMiles: null, positions: [200, 160], beyondTable: 0 },
        ],
      },
    ],
    disqualifiedEarnPoints: false,
    rounding: "NONE" as const,
    zeroFloor: "NONE" as const,
    minimumDistanceForPoints: 0,
    tiebreakers: ["MOST_WINS" as const],
  };
  const perLap = {
    components: [
      { type: "POSITION_TABLE" as const, positions: [50, 40], beyondTable: 0 },
      { type: "LAPS_COMPLETED" as const, perLap: 0.25 },
    ],
    disqualifiedEarnPoints: false,
    rounding: "FLOOR" as const,
    zeroFloor: "NONE" as const,
    minimumDistanceForPoints: 0,
    tiebreakers: ["MOST_WINS" as const],
  };
  const o = computeAll(
    input(
      [season("s60", 1960, bands), season("s72", 1972, perLap)],
      [
        race("short", "s60", 1, { scheduledDistanceMiles: 100 }),
        race("long", "s60", 2, { scheduledDistanceMiles: 500 }),
        race("r72", "s72", 1),
        race("ovr", "s72", 2, { pointsRulesOverride: SIMPLE_TABLE }),
      ],
      [
        ...entries("short", ["a", "b"]),
        ...entries("long", ["b", "a"]),
        ...entries("r72", ["a", "b"], { b: { lapsCompleted: 99 } }),
        ...entries("ovr", ["a", "b"]),
      ],
    ),
  );
  it("distance bands pick the table by scheduled distance", () => {
    expect(entryStat(o, "short:a").driverPoints).toBe(100);
    expect(entryStat(o, "long:b").driverPoints).toBe(200);
    // a: 100 + 160 = 260; b: 80 + 200 = 280
    expect(finalStandings(o, "s60").map((r) => [r.subjectKey, r.points])).toEqual([["b", 280], ["a", 260]]);
  });
  it("per-lap points with rounding down", () => {
    expect(entryStat(o, "r72:a").driverPoints).toBe(75); // 50 + 100 × 0.25
    expect(entryStat(o, "r72:b").driverPoints).toBe(64); // floor(40 + 99 × 0.25 = 64.75)
  });
  it("a race override replaces the season system for that race only", () => {
    expect(entryStat(o, "ovr:a").driverPoints).toBe(10);
  });
});

describe("5. DNQs", () => {
  const o = computeAll(
    input([S], [race("r1", "s1", 1), race("r2", "s1", 2), race("r3", "s1", 3)], [
      ...entries("r1", ["a", "b"]),
      ...entries("r2", ["b"]),
      nonStarter("r2", "a", "DID_NOT_QUALIFY"),
      ...entries("r3", ["a", "b"]),
    ]),
  );
  it("a DNQ is an entry but not a start, earns nothing and breaks consecutive starts", () => {
    const a = line(o, "CAREER", "DRIVER", "a");
    expect(a.entries).toBe(3);
    expect(a.starts).toBe(2);
    expect(a.dnq).toBe(1);
    expect(a.dnf).toBe(0);
    expect(a.longestStartStreak).toBe(1);
    expect(entryStat(o, "r2:a").driverPoints).toBeNull();
    expect(finalStandings(o, "s1").find((r) => r.subjectKey === "a")!.starts).toBe(2);
  });
  it("the field size counts starters only", () => {
    expect(raceStat(o, "r2").starters).toBe(1);
  });
});

describe("6. incomplete data", () => {
  const o = computeAll(
    input([S], [race("r1", "s1", 1), race("r2", "s1", 2)], [
      ...entries("r1", ["a", "b"]),
      ...entries("r2", ["b", "a"], { a: { finishPosition: null, outcome: "STARTED", startPosition: null, lapsCompleted: null } }),
    ]),
  );
  it("unknown finish is excluded from averages, never counted as zero", () => {
    const a = line(o, "CAREER", "DRIVER", "a");
    expect(a.starts).toBe(2);
    expect(a.finishesKnown).toBe(1);
    expect(a.avgFinish).toBe(1);
    expect(a.extra.unknown.finish).toBe(1);
    expect(a.extra.unknown.dnfStatus).toBe(1);
    expect(a.lapsCompletedKnown).toBe(1);
    expect(a.prizeMoney).toBeNull(); // no prize money known anywhere
  });
  it("unknown points are flagged in the standings instead of being 0", () => {
    expect(entryStat(o, "r2:a").driverPoints).toBeNull();
    const a = finalStandings(o, "s1").find((r) => r.subjectKey === "a")!;
    expect(a.points).toBe(10);
    expect(a.unknownPointsRaces).toBe(1);
  });
  it("completeness reports the gaps", () => {
    const c = raceStat(o, "r2").completeness;
    expect(c.RESULTS.status).toBe("INCOMPLETE");
    expect(c.RESULTS.gaps).toContain("1 starters without a finish position");
    expect(c.CAUTIONS.status).toBe("UNKNOWN");
    expect(raceStat(o, "r2").cautions).toBeNull();
  });
});

describe("7. disqualification", () => {
  // a crossed the line first but was disqualified and classified 3rd (last).
  const o = computeAll(
    input([S], [race("r1", "s1", 1)], entries("r1", ["b", "c", "a"], { a: { outcome: "DISQUALIFIED", lapsCompleted: 100 } })),
  );
  it("counts a start and a DQ — not a DNF, not a win, not a top 5, no points", () => {
    const a = line(o, "CAREER", "DRIVER", "a");
    expect([a.starts, a.dq, a.dnf, a.wins, a.top5]).toEqual([1, 1, 0, 0, 0]);
    expect(entryStat(o, "r1:a").driverPoints).toBe(0);
    expect(raceStat(o, "r1").winnerEntryId).toBe("r1:b");
  });
  it("disqualified entries can keep points when the system says so", () => {
    const o2 = computeAll(
      input([season("s1", 1970, { ...SIMPLE_TABLE, disqualifiedEarnPoints: true })], [race("r1", "s1", 1)], entries("r1", ["b", "c", "a"], { a: { outcome: "DISQUALIFIED" } })),
    );
    expect(entryStat(o2, "r1:a").driverPoints).toBe(6);
  });
});

describe("8. relief and substitute drivers", () => {
  // Relief drivers are stored separately (ReliefDriver) and never reach the
  // engine; official credit belongs to the entry's starting driver.
  const o = computeAll(input([S], [race("r1", "s1", 1)], entries("r1", ["sub", "b"])));
  it("the starting (credited) driver gets the win and points", () => {
    expect(line(o, "CAREER", "DRIVER", "sub").wins).toBe(1);
    expect(entryStat(o, "r1:sub").driverPoints).toBe(10);
  });
});

describe("9. corrected result", () => {
  const before = computeAll(input([S], [race("r1", "s1", 1)], entries("r1", ["a", "b"])));
  const after = computeAll(input([S], [race("r1", "s1", 1)], entries("r1", ["b", "a"])));
  it("recomputes wins, points and standings from the corrected data", () => {
    expect(line(before, "CAREER", "DRIVER", "a").wins).toBe(1);
    expect(line(after, "CAREER", "DRIVER", "a").wins).toBe(0);
    expect(finalStandings(after, "s1")[0]!.subjectKey).toBe("b");
  });
});

describe("10. points adjustment", () => {
  const S2 = season("s1", 1970, SIMPLE_TABLE, {
    adjustments: [adjustment({ personId: "a", raceId: "r2", delta: -15 }), adjustment({ personId: "b", delta: 3 })],
  });
  const o = computeAll(input([S2], [race("r1", "s1", 1), race("r2", "s1", 2)], [...entries("r1", ["a", "b"]), ...entries("r2", ["a", "b"])]));
  it("race-linked adjustments apply from their round; others to the final standings", () => {
    const r1 = o.standings.filter((s) => s.round === 1);
    expect(r1.find((s) => s.subjectKey === "a")!.points).toBe(10);
    // after round 2: a 20 − 15 = 5; b 16 + 3 = 19 (final-only)
    const f = finalStandings(o, "s1");
    expect(f.map((r) => [r.subjectKey, r.points])).toEqual([["b", 19], ["a", 5]]);
    expect(f.find((r) => r.subjectKey === "a")!.change).toBe(-1);
  });
});

describe("12. weather-delayed, full distance", () => {
  const o = computeAll(
    input([S], [race("r1", "s1", 1, { weatherOutcome: "DELAYED", delays: [{ durationMinutes: 30 }, { durationMinutes: 45 }] })], entries("r1", ["a", "b"])),
  );
  it("a delay is recorded but never changes positions or creates DNFs", () => {
    const s = raceStat(o, "r1");
    expect([s.isDelayed, s.isShortened, s.weatherDelays, s.weatherMinutes]).toEqual([true, false, 2, 75]);
    expect(line(o, "CAREER", "DRIVER", "a").delayedWins).toBe(1);
    expect(line(o, "CAREER", "DRIVER", "a").shortenedWins).toBe(0);
    expect(line(o, "CAREER", "DRIVER", "b").dnf).toBe(0);
    expect(entryStat(o, "r1:b").driverPoints).toBe(8);
  });
});

describe("13. weather-shortened", () => {
  const rules = {
    components: [
      { type: "POSITION_TABLE" as const, positions: [10, 8], beyondTable: 0 },
      { type: "LAPS_COMPLETED" as const, perLap: 0.1 },
    ],
    disqualifiedEarnPoints: false,
    rounding: "NONE" as const,
    zeroFloor: "NONE" as const,
    minimumDistanceForPoints: 0,
    tiebreakers: ["MOST_WINS" as const],
  };
  const o = computeAll(
    input(
      [season("s1", 1970, rules)],
      [race("r1", "s1", 1, { weatherOutcome: "SHORTENED", actualLaps: 60, actualDistanceMiles: 60 })],
      entries("r1", ["a", "b"], { a: { lapsCompleted: 60 }, b: { lapsCompleted: 60 } }),
    ),
  );
  it("counts as a completed race and an official win", () => {
    expect(raceStat(o, "r1").isShortened).toBe(true);
    const a = line(o, "CAREER", "DRIVER", "a");
    expect([a.starts, a.wins, a.shortenedWins]).toEqual([1, 1, 1]);
    expect(entryStat(o, "r1:a").driverPoints).toBe(16); // 10 + 60 × 0.1
  });
  it("is counted in track and season weather totals", () => {
    const t = o.eventAggregates.find((e) => e.key === "TRACK|track-x")!;
    expect([t.races, t.shortened, t.delayed]).toEqual([1, 1, 0]);
    expect(records(o, "weather.shortenedAtTrack")[0]).toMatchObject({ subjectId: "track-x", value: 1 });
  });
});

describe("14. multiple cautions", () => {
  it("itemised cautions give the totals when no official total is recorded", () => {
    const o = computeAll(input([S], [race("r1", "s1", 1, { cautionDetails: [{ laps: 4 }, { laps: 5 }, { laps: 6 }] })], entries("r1", ["a"])));
    expect([raceStat(o, "r1").cautions, raceStat(o, "r1").cautionLaps]).toEqual([3, 15]);
  });
  it("the official total wins and itemised rows are never added on top", () => {
    const o = computeAll(input([S], [race("r1", "s1", 1, { cautions: 5, cautionDetails: [{ laps: 4 }, { laps: 5 }, { laps: 6 }] })], entries("r1", ["a"])));
    const s = raceStat(o, "r1");
    expect(s.cautions).toBe(5);
    expect(s.cautionLaps).toBeNull(); // only 3 of 5 itemised
    expect(s.completeness.CAUTIONS.gaps).toContain("3 of 5 cautions itemised");
  });
  it("season aggregates: total, known races and average laps per caution", () => {
    const o = computeAll(
      input([S], [race("r1", "s1", 1, { cautions: 4, cautionLaps: 20 }), race("r2", "s1", 2, { cautions: 6, cautionLaps: 40 }), race("r3", "s1", 3)], [
        ...entries("r1", ["a"]),
        ...entries("r2", ["a"]),
        ...entries("r3", ["a"]),
      ]),
    );
    const s = o.eventAggregates.find((e) => e.key === "SEASON|s1")!;
    expect([s.cautions, s.cautionsKnown, s.races, s.extra.avgLapsPerCaution]).toEqual([10, 2, 3, 6]);
    // r3 unknown → season not eligible for "most cautions in a season"
    expect(records(o, "season.cautions")).toHaveLength(0);
    expect(records(o, "race.cautions")[0]).toMatchObject({ raceId: "r2", value: 6 });
  });
  it("too many itemised cautions is a validation error", () => {
    const a = analyzeRace(race("r1", "s1", 1, { cautions: 1, cautionDetails: [{ laps: 1 }, { laps: 2 }] }), entries("r1", ["a"]), "s1");
    expect(a.stat.issues.map((i) => i.code)).toContain("CAUTION_DETAIL_EXCEEDS");
  });
});

describe("15. multiple red flags", () => {
  const o = computeAll(input([S], [race("r1", "s1", 1, { redFlagDetails: [{ durationMinutes: 20 }, { durationMinutes: 35 }] })], entries("r1", ["a"])));
  it("counts, total, longest and average", () => {
    const s = raceStat(o, "r1");
    expect([s.redFlags, s.redFlagMinutes]).toEqual([2, 55]);
    const all = o.eventAggregates.find((e) => e.key === "ALL|-")!;
    expect([all.extra.longestRedFlagMinutes, all.extra.avgRedFlagMinutes, all.extra.mostRedFlagsInRace]).toEqual([35, 27.5, 2]);
    expect(records(o, "race.longestRedFlag")[0]).toMatchObject({ value: 35, raceId: "r1" });
  });
  it("no red-flag rows means unknown unless the category is marked verified", () => {
    const unknown = computeAll(input([S], [race("r1", "s1", 1)], entries("r1", ["a"])));
    expect(raceStat(unknown, "r1").redFlags).toBeNull();
    const none = computeAll(input([S], [race("r1", "s1", 1, { dataStatus: { RED_FLAGS: "VERIFIED" } })], entries("r1", ["a"])));
    expect(raceStat(none, "r1").redFlags).toBe(0);
  });
});

describe("16. multiple leaders", () => {
  const o = computeAll(
    input([season("s1", 1975, LATFORD_LIKE)], [race("r1", "s1", 1, { leadChanges: 4 })], entries("r1", ["a", "b", "c", "d"], { a: { lapsLed: 60 }, b: { lapsLed: 30 }, c: { lapsLed: 10 } })),
  );
  it("complete laps led: unknown rows are zero, leaders derived, bonuses awarded", () => {
    const s = raceStat(o, "r1");
    expect([s.leaders, s.leadChanges]).toEqual([3, 4]);
    expect(entryStat(o, "r1:a").driverPoints).toBe(185); // 175 + 5 led + 5 most
    expect(entryStat(o, "r1:b").driverPoints).toBe(175); // 170 + 5 led
    expect(entryStat(o, "r1:d").driverPoints).toBe(160); // 160, led 0 (resolved from the complete total)
    expect(line(o, "CAREER", "DRIVER", "c").racesLed).toBe(1);
    expect(records(o, "race.lapsLed")[0]).toMatchObject({ subjectId: "a", value: 60 });
  });
});

describe("17. incomplete laps led", () => {
  it("the most-laps-led bonus is still known when no unknown could exceed the leader", () => {
    // a 50, c 20 known; b unknown can have at most 30 → a led the most.
    const o = computeAll(input([season("s1", 1975, LATFORD_LIKE)], [race("r1", "s1", 1)], entries("r1", ["a", "b", "c"], { a: { lapsLed: 50 }, c: { lapsLed: 20 } })));
    expect(entryStat(o, "r1:a").driverPoints).toBe(185);
    // Did b lead a lap? Unknown: confirmed 170 (2nd), possibly 175 — never read as zero (S10).
    expect(entryStat(o, "r1:b").driverPoints).toBe(170);
    expect(entryStat(o, "r1:b").driverMaxPoints).toBe(175);
    expect(raceStat(o, "r1").leaders).toBeNull();
    expect(raceStat(o, "r1").completeness.LAPS_LED.gaps).toContain("Laps led account for 70 of 100 laps");
  });
  it("…and unknown when an unknown entry could have led more", () => {
    const o = computeAll(input([season("s1", 1975, LATFORD_LIKE)], [race("r1", "s1", 1)], entries("r1", ["a", "b", "c"], { a: { lapsLed: 30 }, c: { lapsLed: 20 } })));
    // Most-laps leader cannot be established: nobody gets it; a and b could have.
    expect(entryStat(o, "r1:a").driverPoints).toBe(180); // 175 + 5 led
    expect(entryStat(o, "r1:a").driverMaxPoints).toBe(185);
    expect(entryStat(o, "r1:b").driverMaxPoints).toBe(180); // 170 + 5 led + 5 most
    expect(entryStat(o, "r1:c").driverMaxPoints).toBe(170); // 165 + 5 led; 20 < 30, never the most
    expect(o.raceStats[0]!.issues.some((i) => i.code === "MOST_LED_UNKNOWN")).toBe(true);
  });
  it("laps led above race laps is a validation error", () => {
    const a = analyzeRace(race("r1", "s1", 1), entries("r1", ["a", "b"], { a: { lapsLed: 80 }, b: { lapsLed: 30 } }), "s1");
    expect(a.stat.issues.find((i) => i.code === "LAPS_LED_EXCEED")?.level).toBe("error");
  });
});

describe("18. fastest lap", () => {
  const o = computeAll(
    input([S], [race("r1", "s1", 1, { poleEntryId: "r1:a", fastestLap: { entryId: "r1:b", timeSec: 30.123, speedMph: 150.5, lap: 12 } })], entries("r1", ["a", "b"], { a: { qualifyingSpeedMph: 145 } })),
  );
  it("is credited separately from the pole", () => {
    expect(line(o, "CAREER", "DRIVER", "b").fastestLaps).toBe(1);
    expect(line(o, "CAREER", "DRIVER", "b").poles).toBe(0);
    expect(line(o, "CAREER", "DRIVER", "a").poles).toBe(1);
    expect(records(o, "layout.fastestRaceLap", { trackId: "track-x", layoutId: "layout-x1" })[0]).toMatchObject({ subjectId: "b", value: 150.5 });
    expect(records(o, "layout.fastestQualifying", { trackId: "track-x", layoutId: "layout-x1" })[0]).toMatchObject({ subjectId: "a", value: 145 });
  });
  it("is unknown (not zero) when not recorded", () => {
    const o2 = computeAll(input([S], [race("r1", "s1", 1)], entries("r1", ["a"])));
    expect(raceStat(o2, "r1").completeness.FASTEST_LAP.status).toBe("UNKNOWN");
  });
});

describe("19. multiple tracks", () => {
  const o = computeAll(
    input([S], [race("r1", "s1", 1, { trackId: "t1", layoutId: "t1-l" }), race("r2", "s1", 2, { trackId: "t2", layoutId: "t2-l" }), race("r3", "s1", 3, { trackId: "t1", layoutId: "t1-l" })], [
      ...entries("r1", ["a", "b"]),
      ...entries("r2", ["b", "a"]),
      ...entries("r3", ["a", "b"]),
    ]),
  );
  it("driver track lines split by track", () => {
    const at1 = line(o, "TRACK", "DRIVER", "a", null, "t1");
    const at2 = line(o, "TRACK", "DRIVER", "a", null, "t2");
    expect([at1.starts, at1.wins, at1.longestWinStreak]).toEqual([2, 2, 2]);
    expect([at2.starts, at2.wins, at2.bestFinish]).toEqual([1, 0, 2]);
  });
  it("track records only use that track", () => {
    expect(records(o, "track.career.wins", { trackId: "t1" })[0]).toMatchObject({ subjectId: "a", value: 2 });
    expect(records(o, "track.streak.wins", { trackId: "t1" })[0]).toMatchObject({ subjectId: "a", value: 2 });
    expect(records(o, "track.career.wins", { trackId: "t2" })[0]).toMatchObject({ subjectId: "b", value: 1 });
  });
});

describe("20. different records at different configurations", () => {
  const o = computeAll(
    input([season("s6", 1965), season("s7", 1975)], [race("old", "s6", 1, { layoutId: "short" }), race("new", "s7", 1, { layoutId: "long" })], [
      ...entries("old", ["a"], { a: { qualifyingSpeedMph: 180 } }),
      ...entries("new", ["b"], { b: { qualifyingSpeedMph: 190 } }),
    ]),
  );
  it("speed records are never combined across layouts", () => {
    expect(records(o, "layout.fastestQualifying", { trackId: "track-x", layoutId: "short" }).map((r) => [r.subjectId, r.value])).toEqual([["a", 180]]);
    expect(records(o, "layout.fastestQualifying", { trackId: "track-x", layoutId: "long" }).map((r) => [r.subjectId, r.value])).toEqual([["b", 190]]);
  });
  it("track records can be viewed by period", () => {
    expect(records(o, "track.career.wins", { trackId: "track-x", period: "1960s" }).map((r) => r.subjectId)).toEqual(["a"]);
    expect(records(o, "track.career.wins", { trackId: "track-x", period: "1970s" }).map((r) => r.subjectId)).toEqual(["b"]);
    expect(records(o, "track.career.wins", { trackId: "track-x" })).toHaveLength(2);
  });
});

describe("21. record tie", () => {
  const o = computeAll(
    input([S], [race("r1", "s1", 1), race("r2", "s1", 2), race("r3", "s1", 3), race("r4", "s1", 4), race("r5", "s1", 5)], [
      ...entries("r1", ["a", "b", "c"]),
      ...entries("r2", ["b", "a", "c"]),
      ...entries("r3", ["a", "b", "c"]),
      ...entries("r4", ["b", "a", "c"]),
      ...entries("r5", ["c", "a", "b"]),
    ]),
  );
  it("tied holders share the rank; the next rank skips", () => {
    expect(records(o, "career.wins").map((r) => [r.subjectId, r.rank, r.value])).toEqual([["a", 1, 2], ["b", 1, 2], ["c", 3, 1]]);
  });
});

describe("22. correction changes a track record", () => {
  const build = (speed: number) =>
    computeAll(input([S], [race("r1", "s1", 1)], entries("r1", ["a", "b"], { a: { qualifyingSpeedMph: 160 }, b: { qualifyingSpeedMph: speed } })));
  it("the holder follows the corrected data", () => {
    const k = { trackId: "track-x", layoutId: "layout-x1" };
    expect(records(build(150), "layout.fastestQualifying", k)[0]!.subjectId).toBe("a");
    expect(records(build(165), "layout.fastestQualifying", k)[0]!.subjectId).toBe("b");
  });
});

describe("23. correction changes a championship", () => {
  const build = (lastRace: string[]) =>
    computeAll(input([S], [race("r1", "s1", 1), race("r2", "s1", 2)], [...entries("r1", ["a", "b"]), ...entries("r2", lastRace)]));
  it("moves the title and the career championship count", () => {
    // a: 10 + 10 = 20 vs b 16 → a champion. Corrected: a 10 + 6 = 16, b 8 + 10 = 18 → b.
    const before = build(["a", "b", "c"]);
    const after = build(["b", "c", "a"]);
    expect(finalStandings(before, "s1")[0]!.subjectKey).toBe("a");
    expect(finalStandings(after, "s1")[0]!.subjectKey).toBe("b");
    expect(line(before, "CAREER", "DRIVER", "a").championships).toBe(1);
    expect(line(after, "CAREER", "DRIVER", "a").championships).toBe(0);
    expect(line(after, "CAREER", "DRIVER", "b").championships).toBe(1);
  });
  it("an incomplete season awards no championship", () => {
    const o = computeAll(input([season("s1", 1970, SIMPLE_TABLE, { complete: false })], [race("r1", "s1", 1)], entries("r1", ["a"])));
    expect(line(o, "CAREER", "DRIVER", "a").championships).toBe(0);
    expect(line(o, "SEASON", "DRIVER", "a", "s1").championships).toBeNull();
  });
});

describe("24. red flag plus cautions", () => {
  const o = computeAll(input([S], [race("r1", "s1", 1, { cautions: 4, cautionLaps: 20, redFlagDetails: [{ durationMinutes: 30 }] })], entries("r1", ["a"])));
  it("red-flag time is never added to caution laps", () => {
    const s = raceStat(o, "r1");
    expect([s.cautions, s.cautionLaps, s.redFlags, s.redFlagMinutes]).toEqual([4, 20, 1, 30]);
  });
});

describe("validation and engine rules", () => {
  it("finish positions must be 1..n without gaps", () => {
    const a = analyzeRace(race("r1", "s1", 1), entries("r1", ["a", "b"], { b: { finishPosition: 3 } }), "s1");
    expect(a.stat.issues.map((i) => i.code)).toEqual(expect.arrayContaining(["FINISH_BEYOND_FIELD"]));
  });
  it("exhibitions can count for nothing while staying on record", () => {
    const o = computeAll(input([S], [race("ex", "s1", null, { countsForStats: false })], entries("ex", ["a"])));
    expect(o.statLines).toHaveLength(0);
    expect(raceStat(o, "ex").winnerEntryId).toBe("ex:a");
  });
  it("draft (unpublished) results are invisible to the engine", () => {
    const o = computeAll(input([S], [race("r1", "s1", 1, { published: false })], entries("r1", ["a"])));
    expect(o.entryStats).toHaveLength(0);
    expect(o.standings).toHaveLength(0);
  });
  it("entries not eligible for points still count as starts and wins", () => {
    const o = computeAll(input([S], [race("r1", "s1", 1)], entries("r1", ["a", "b"], { a: { pointsEligible: false } })));
    expect(line(o, "CAREER", "DRIVER", "a").wins).toBe(1);
    expect(finalStandings(o, "s1").map((r) => r.subjectKey)).toEqual(["b"]);
  });
  it("is deterministic", () => {
    const i = input([S], [race("r1", "s1", 1)], entries("r1", ["a", "b"]));
    expect(JSON.stringify(computeAll(i))).toBe(JSON.stringify(computeAll(i)));
  });
});


describe("NASCAR Rewritten points system", () => {
  const R = NASCAR_REWRITTEN_POINTS;
  const field = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];
  const o = computeAll(
    input(
      [season("nr", 1949, R)],
      [race("r1", "nr", 1, { poleEntryId: "r1:c" })],
      entries("r1", field, Object.fromEntries(field.map((d) => [d, { lapsLed: d === "a" ? 60 : d === "b" ? 40 : 0 }]))),
    ),
  );
  it("pays 100-90…10 to the top ten and nothing below", () => {
    expect(entryStat(o, "r1:d").driverPoints).toBe(70);
    expect(entryStat(o, "r1:j").driverPoints).toBe(10);
    expect(entryStat(o, "r1:k").driverPoints).toBe(0);
    expect(entryStat(o, "r1:l").driverPoints).toBe(0);
  });
  it("adds 5 for the pole, 1 for leading a lap and 1 more for leading the most", () => {
    expect(entryStat(o, "r1:a").driverPoints).toBe(102); // 100 + 1 + 1
    expect(entryStat(o, "r1:b").driverPoints).toBe(91); // 90 + 1
    expect(entryStat(o, "r1:c").driverPoints).toBe(85); // 80 + 5
  });
  it("a winner who leads no laps gets no lap bonus", () => {
    const w = computeAll(input([season("nr", 1949, R)], [race("r1", "nr", 1, { poleEntryId: "r1:a" })], entries("r1", ["a", "b"], { a: { lapsLed: 0 }, b: { lapsLed: 100 } })));
    expect(entryStat(w, "r1:a").driverPoints).toBe(105); // 100 + recorded pole, no lap bonus
    expect(entryStat(w, "r1:b").driverPoints).toBe(92);
  });
  it("undocumented bonuses are confirmed as nothing and shown as possible, never guessed", () => {
    // No pole recorded, no lap leaders documented.
    const u = computeAll(input([season("nr", 1949, R)], [race("r1", "nr", 1)], entries("r1", ["a", "b"])));
    expect(entryStat(u, "r1:a").driverPoints).toBe(100);
    expect(entryStat(u, "r1:a").driverMaxPoints).toBe(107); // + pole (qualified 1st) 5 + led 1 + most 1
    expect(entryStat(u, "r1:b").driverMaxPoints).toBe(92); // + led 1 + most 1; did not qualify 1st
    const f = finalStandings(u, "nr");
    expect(f.map((r) => [r.subjectKey, r.points, r.maxPoints])).toEqual([["a", 100, 107], ["b", 90, 92]]);
  });
  const floorCase = (zeroFloor: "NONE" | "RUNNING" | "FINAL") =>
    computeAll(
      input(
        [season("nr", 1949, { ...R, zeroFloor }, { adjustments: [adjustment({ personId: "j", raceId: "r1", delta: -50 })] })],
        [race("r1", "nr", 1), race("r2", "nr", 2)],
        [
          ...entries("r1", field, Object.fromEntries(field.map((d) => [d, { lapsLed: d === "a" ? 1 : 0 }]))),
          ...entries("r2", ["j", "a"], { j: { lapsLed: 0 }, a: { lapsLed: 1 } }),
        ],
      ),
    );
  const pts = (o: EngineOutput, round: number) => o.standings.find((s) => s.subjectKey === "j" && s.round === round && s.championship === "DRIVER")!.points;
  it("RUNNING floor: a penalty stops at zero and later points build from zero", () => {
    const f = floorCase("RUNNING");
    expect(pts(f, 1)).toBe(0); // 10 − 50 → 0
    expect(pts(f, 2)).toBe(100); // 0 + win 100 (no pole recorded)
  });
  it("FINAL floor: shown as zero, but the penalty still counts against later points", () => {
    const f = floorCase("FINAL");
    expect(pts(f, 1)).toBe(0); // true total −40, shown 0
    expect(pts(f, 2)).toBe(60); // −40 + 100
  });
  it("no floor: totals can go negative", () => {
    expect(pts(floorCase("NONE"), 1)).toBe(-40);
  });
});

describe("approved scoring decisions S1–S10 (NASCAR Rewritten points)", () => {
  const R = NASCAR_REWRITTEN_POINTS;
  const nr = (ext: Parameters<typeof season>[3] = {}) => season("nr", 1949, R, ext);
  const pts = (o: EngineOutput, id: string) => entryStat(o, id).driverPoints;
  const max = (o: EngineOutput, id: string) => entryStat(o, id).driverMaxPoints;

  it("S1: poles break a tie that wins and countback leave level", () => {
    // Two rounds; a and b each have a 1st and a 2nd (190), but only a won a recorded pole.
    // a: r1 1st 100 + led/most 2 + pole 5 = 107, r2 2nd 90 = 197. b: r1 2nd 90, r2 1st 100 + 2 = 192.
    // Make points equal by giving b a +5 adjustment: 197 each.
    const o = computeAll(
      input(
        [nr({ adjustments: [adjustment({ personId: "b", delta: 5 })] })],
        [race("r1", "nr", 1, { poleEntryId: "r1:a" }), race("r2", "nr", 2, { poleEntryId: "r2:c" })],
        [
          ...entries("r1", ["a", "b", "c"], { a: { lapsLed: 100 }, b: { lapsLed: 0 }, c: { lapsLed: 0 } }),
          ...entries("r2", ["b", "a", "c"], { a: { lapsLed: 0 }, b: { lapsLed: 100 }, c: { lapsLed: 0 } }),
        ],
      ),
    );
    const f = finalStandings(o, "nr");
    expect(f.slice(0, 2).map((r) => [r.subjectKey, r.points, r.position])).toEqual([["a", 197, 1], ["b", 197, 2]]);
    expect(f[0]!.tiebreak).toBe("Tie on points broken by: Most poles");
  });

  it("S2: every driver tied for most laps led receives the bonus", () => {
    const o = computeAll(input([nr()], [race("r1", "nr", 1, { poleEntryId: "r1:c" })], entries("r1", ["a", "b", "c"], { a: { lapsLed: 50 }, b: { lapsLed: 50 }, c: { lapsLed: 0 } })));
    expect([pts(o, "r1:a"), pts(o, "r1:b")]).toEqual([102, 92]);
  });

  it("S3: a disqualified car scores nothing, and its laps still decide the most-laps leader", () => {
    const o = computeAll(
      input([nr()], [race("r1", "nr", 1, { poleEntryId: "r1:a" })], entries("r1", ["a", "b", "c"], { a: { outcome: "DISQUALIFIED", lapsLed: 70 }, b: { lapsLed: 30 }, c: { lapsLed: 0 } })),
    );
    expect(pts(o, "r1:a")).toBe(0);
    expect(max(o, "r1:a")).toBe(0);
    expect(pts(o, "r1:b")).toBe(91); // 2nd 90 + led 1; not the most (a led 70)
  });

  it("S4: only a recorded pole won by qualifying pays, and an absent pole winner passes nothing on", () => {
    const byPoints = computeAll(input([nr()], [race("r1", "nr", 1, { poleEntryId: "r1:b", poleMethod: "POINTS" })], entries("r1", ["a", "b"], { a: { lapsLed: 100 }, b: { lapsLed: 0 } })));
    expect(pts(byPoints, "r1:b")).toBe(90);
    expect(entryStat(byPoints, "r1:b").isPole).toBe(true); // still recorded as the pole
    const absent = computeAll(
      input([nr()], [race("r1", "nr", 1, { poleEntryId: "r1:p" })], [
        ...entries("r1", ["a", "b"], { a: { lapsLed: 100, qualifyingPosition: 2 }, b: { lapsLed: 0, qualifyingPosition: 3 } }),
        nonStarter("r1", "p", "DID_NOT_START", { qualifyingPosition: 1 }),
      ]),
    );
    expect(entryStat(absent, "r1:p").driverPoints).toBeNull(); // not a starter: no points at all
    expect(pts(absent, "r1:a")).toBe(102); // no pole bonus handed down
  });

  it("S5: a race stopped before halfway pays nothing; past halfway it pays in full", () => {
    const short = computeAll(input([nr()], [race("r1", "nr", 1, { poleEntryId: "r1:a", actualLaps: 49 })], entries("r1", ["a", "b"], { a: { lapsLed: 49, lapsCompleted: 49 }, b: { lapsLed: 0, lapsCompleted: 49 } })));
    expect([pts(short, "r1:a"), pts(short, "r1:b")]).toEqual([0, 0]);
    expect(entryStat(short, "r1:a").isWin).toBe(true); // still the race winner
    const half = computeAll(input([nr()], [race("r1", "nr", 1, { poleEntryId: "r1:a", actualLaps: 50 })], entries("r1", ["a", "b"], { a: { lapsLed: 50, lapsCompleted: 50 }, b: { lapsLed: 0, lapsCompleted: 50 } })));
    expect(pts(half, "r1:a")).toBe(107);
    const unknown = computeAll(
      input([nr()], [race("r1", "nr", 1, { poleEntryId: "r1:a", actualLaps: null, actualDistanceMiles: null, weatherOutcome: "SHORTENED" })], entries("r1", ["a", "b"], { a: { lapsLed: 0 }, b: { lapsLed: 0 } })),
    );
    expect(pts(unknown, "r1:a")).toBeNull(); // shortened, distance unrecorded: unknown, not guessed
  });

  it("S7: owner points are per owner + car number, never combined", () => {
    const o = computeAll(
      input([nr()], [race("r1", "nr", 1, { poleEntryId: "r1:a" })], entries("r1", ["a", "b", "c"], {
        a: { teamId: "owner-1", carNumber: "22", lapsLed: 100 },
        b: { teamId: "owner-1", carNumber: "7", lapsLed: 0 },
        c: { teamId: "owner-2", carNumber: "22", lapsLed: 0 },
      })),
    );
    expect(finalStandings(o, "nr", "OWNER").map((r) => [r.subjectKey, r.points])).toEqual([["owner-1#22", 107], ["owner-1#7", 90], ["owner-2#22", 80]]);
  });

  it("S9: penalties stop at zero as they happen and later points build from zero", () => {
    const o = computeAll(
      input([nr({ adjustments: [adjustment({ personId: "b", raceId: "r1", delta: -200 })] })], [race("r1", "nr", 1, { poleEntryId: "r1:a" }), race("r2", "nr", 2, { poleEntryId: "r2:a" })], [
        ...entries("r1", ["a", "b"], { a: { lapsLed: 100 }, b: { lapsLed: 0 } }),
        ...entries("r2", ["a", "b"], { a: { lapsLed: 100 }, b: { lapsLed: 0 } }),
      ]),
    );
    const b = (round: number) => o.standings.find((s) => s.subjectKey === "b" && s.round === round && s.championship === "DRIVER")!.points;
    expect([b(1), b(2)]).toEqual([0, 90]);
  });

  describe("S10: lap leaders", () => {
    it("a driver documented as leading, with no lap count, gets the +1", () => {
      const o = computeAll(input([nr()], [race("r1", "nr", 1, { poleEntryId: "r1:b" })], entries("r1", ["a", "b"], { a: { ledLap: true }, b: { ledLap: false } })));
      expect(pts(o, "r1:a")).toBe(101); // most-laps leader not established → no +1 for it
      expect(max(o, "r1:a")).toBe(102);
      expect(pts(o, "r1:b")).toBe(95); // pole; documented as not leading
      expect(max(o, "r1:b")).toBe(95);
    });
    it("a documented most-laps leader gets the bonus without lap counts", () => {
      const o = computeAll(
        input([nr()], [race("r1", "nr", 1, { poleEntryId: "r1:b", mostLapsLedEntryId: "r1:b" })], entries("r1", ["a", "b", "c"], { a: { ledLap: true }, b: { ledLap: true } })),
      );
      expect([pts(o, "r1:a"), pts(o, "r1:b")]).toEqual([101, 97]); // b: 90 + 5 + 1 + 1
      expect(max(o, "r1:a")).toBe(101); // most-led is established: no longer possible for a
      expect(max(o, "r1:c")).toBe(81); // c's leading is undocumented: confirmed 80, possibly +1
    });
    it("when every lap leader is recorded, an unrecorded car did not lead", () => {
      const o = computeAll(
        input([nr()], [race("r1", "nr", 1, { poleEntryId: "r1:b", mostLapsLedEntryId: "r1:a", lapLeadersComplete: true })], entries("r1", ["a", "b", "c"], { a: { ledLap: true } })),
      );
      expect([pts(o, "r1:a"), pts(o, "r1:b"), pts(o, "r1:c")]).toEqual([102, 95, 80]);
      expect([max(o, "r1:b"), max(o, "r1:c")]).toEqual([95, 80]);
    });
    it("most laps led that cannot be established goes to nobody; the race is marked incomplete", () => {
      const o = computeAll(input([nr()], [race("r1", "nr", 1, { poleEntryId: "r1:a" })], entries("r1", ["a", "b"], { a: { ledLap: true }, b: { ledLap: true } })));
      expect([pts(o, "r1:a"), pts(o, "r1:b")]).toEqual([106, 91]);
      expect([max(o, "r1:a"), max(o, "r1:b")]).toEqual([107, 92]);
      expect(raceStat(o, "r1").completeness.LAPS_LED.gaps).toContain("Most-laps leader cannot be established");
    });
    it("a documented most-laps leader that conflicts with the lap counts is an error", () => {
      const a = analyzeRace(race("r1", "nr", 1, { mostLapsLedEntryId: "r1:b" }), entries("r1", ["a", "b"], { a: { lapsLed: 60 }, b: { lapsLed: 40 } }), "nr");
      expect(a.stat.issues.find((i) => i.code === "MOST_LED_CONFLICT")?.level).toBe("error");
    });
  });
});
