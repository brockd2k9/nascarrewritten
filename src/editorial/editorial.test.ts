import { describe, expect, it } from "vitest";
import { checkContent, parseNumber, parseOrdinal, sentences, type FactContext } from "./factcheck";
import { cleanSections, composeBody, sectionsOf } from "./sections";
import { applyTokens, malformedTokens, parseTokens, tokenShape, type ResolvedToken } from "./tokens";

/** A small hand-built universe: the fictional 1987 test season. */
function ctx(over: Partial<FactContext> = {}, doc: Partial<FactContext["doc"]> = {}): FactContext {
  const P = (id: string, first: string, last: string) => ({ id, slug: `${first}-${last}`.toLowerCase(), name: `${first} ${last}`, first, last, nickname: null, aliases: [] });
  return {
    currentDate: "1992-02-01",
    currentYear: 1992,
    doc: { kind: "RACE_RECAP", date: null, personId: null, raceId: "r1", seasonYear: null, teamId: null, trackId: null, relationCount: 0, relatedPersonIds: [], ...doc },
    people: [P("ab", "Alton", "Brisco"), P("dh", "Dewey", "Hargrove"), P("lp", "Lyle", "Penwright"), P("ct", "Cass", "Tolliver"), P("hb", "Hank", "Brisco")],
    teams: [
      { id: "bbr", names: ["Brisco Brothers Racing"] },
      { id: "hm", names: ["Hargrove Motorsports"] },
      { id: "css", names: ["Coastal Speed Shop"] },
    ],
    champions: { 1987: { driverId: "ab", name: "Alton Brisco" } },
    seasons: { 1987: "COMPLETE", 1988: "IN_PROGRESS" },
    careers: {
      ab: { starts: 3, wins: 1, poles: 1, top5: 3, top10: 3, championships: 1, position: null, points: null },
      dh: { starts: 3, wins: 1, poles: 1, top5: 3, top10: 3, championships: 0, position: null, points: null },
    },
    seasonLines: { ab: { 1987: { starts: 3, wins: 1, poles: 1, top5: 3, top10: 3, championships: 1, position: 1, points: 535 } } },
    driverTeams: { ab: { 1987: ["bbr"] }, dh: { 1987: ["hm"] } },
    race: {
      id: "r1",
      slug: "brisco-200",
      name: "Brisco 200",
      year: 1987,
      date: "1987-03-01",
      published: true,
      winnerId: "ab",
      winnerName: "Alton Brisco",
      poleId: "dh",
      cautions: 2,
      leadChanges: 3,
      laps: 200,
      entries: [
        { personId: "ab", name: "Alton Brisco", finish: 1, start: 2, lapsLed: 120, teamId: "bbr", teamName: "Brisco Brothers Racing", starter: true },
        { personId: "dh", name: "Dewey Hargrove", finish: 2, start: 1, lapsLed: 80, teamId: "hm", teamName: "Hargrove Motorsports", starter: true },
        { personId: "lp", name: "Lyle Penwright", finish: 3, start: 3, lapsLed: 0, teamId: "css", teamName: "Coastal Speed Shop", starter: true },
      ],
    },
    season: null,
    subjectTotals: {},
    brokenLinks: [],
    ...over,
  };
}
const check = (text: string, c = ctx(), kind = "RACE_RECAP", tokens = new Map<string, ResolvedToken>()) =>
  checkContent({ kind, title: "Recap", sections: { recap: text }, tokens }, c);
const codes = (text: string, c?: FactContext, kind?: string) => check(text, c, kind).issues.map((i) => `${i.level}:${i.code}`);

describe("sections", () => {
  it("composes a body and reads it back", () => {
    const s = cleanSections("RACE_RECAP", { preview: " Setting. ", recap: "The race.", bogus: "x", keyMoments: "" });
    expect(s).toEqual({ preview: "Setting.", recap: "The race." });
    const body = composeBody("RACE_RECAP", s);
    expect(body).toBe("## Race Preview\n\nSetting.\n\n## The Race\n\nThe race.");
    expect(sectionsOf("RACE_RECAP", { body })).toEqual(s);
    expect(sectionsOf("RACE_RECAP", { body: "Old plain text." })).toEqual({ preview: "Old plain text." });
    expect(composeBody("ARTICLE", { body: "Text" })).toBe("Text");
  });
});

describe("tokens", () => {
  it("parses and validates", () => {
    const [t] = parseTokens('Petty won {{wins driver:richard-petty season:1975}} races and {{photo media:vl-1975 caption:"In victory lane"}}.');
    expect(t).toMatchObject({ name: "wins", args: { driver: "richard-petty", season: "1975" } });
    expect(tokenShape(t!)).toMatchObject({ subject: "driver", ref: "richard-petty", season: 1975 });
    expect(parseTokens('{{photo media:x caption:"Two words"}}')[0]!.args.caption).toBe("Two words");
    expect(tokenShape(parseTokens("{{wins}}")[0]!)).toHaveProperty("error");
    expect(tokenShape(parseTokens("{{bogus driver:x}}")[0]!)).toHaveProperty("error");
    expect(tokenShape(parseTokens("{{wins driver:x season:75}}")[0]!)).toHaveProperty("error");
    expect(tokenShape(parseTokens("{{winner race:daytona}}")[0]!)).toHaveProperty("error");
    expect(tokenShape(parseTokens("{{wins driver:x team:y}}")[0]!)).toHaveProperty("error");
    expect(malformedTokens("{{wins driver: x}} and {{ok driver:x}}")).toEqual(["{{wins driver: x}}"]);
  });
  it("applies resolved values; unresolved tokens never leak into public text", () => {
    const m = new Map<string, ResolvedToken>([["{{wins driver:a}}", { ok: true, text: "47", value: 47, deps: [] }]]);
    expect(applyTokens("{{wins driver:a}} wins, {{poles driver:a}} poles", m)).toBe("47 wins, — poles");
  });
});

describe("fact checker: race recaps", () => {
  it("accepts a recap that agrees with the results", () => {
    const r = check("Alton Brisco won the Brisco 200. Dewey Hargrove finished second after leading 80 laps, and Brisco led 120 laps. Hargrove started from the pole.");
    expect(r.errors).toBe(0);
  });
  it("catches a wrong winner, finish, laps led and pole", () => {
    expect(codes("Dewey Hargrove won the Brisco 200.")).toContain("error:CONTRADICTS_WINNER");
    expect(codes("It was a victory for Lyle Penwright.")).toContain("error:CONTRADICTS_WINNER");
    expect(codes("Penwright finished second.")).toContain("error:CONTRADICTS_FINISH");
    expect(codes("Brisco led 90 laps.")).toContain("error:CONTRADICTS_LAPS_LED");
    expect(codes("Brisco took the pole.")).toContain("error:CONTRADICTS_POLE");
    expect(codes("Cass Tolliver finished fourth.")).toContain("error:NOT_IN_RACE");
  });
  it("does not misread past wins, points positions or pole wins", () => {
    expect(check("Hargrove, who won here in 1986, was second in points.").errors).toBe(0);
    expect(check("Hargrove won the pole. Brisco won the race.").errors).toBe(0);
    expect(check("Hargrove had won the previous week.").errors).toBe(0);
    expect(check("Penwright took the lead on lap 50.").errors).toBe(0);
  });
  it("disambiguates shared last names by the race entry list", () => {
    // Hank Brisco is in context but not in this race: "Brisco" means Alton.
    expect(check("Brisco won going away.").errors).toBe(0);
  });
  it("flags typed race figures and unpublished results", () => {
    expect(codes("There were 5 cautions.")).toContain("error:CONTRADICTS_RACE_STAT");
    expect(codes("There were two cautions.")).toContain("warning:TYPED_STATISTIC");
    const c = ctx();
    c.race!.published = false;
    expect(codes("Brisco won.", c)).toContain("error:RESULTS_NOT_PUBLISHED");
    c.race!.entries = [];
    expect(codes("Brisco won.", c)).toContain("warning:NO_RESULTS");
  });
  it("warns when the winner is never named", () => {
    expect(codes("A fine day at the speedway.")).toContain("warning:WINNER_NOT_MENTIONED");
  });
  it("checks the team a driver drove for in the race", () => {
    expect(codes("Brisco, driving for Hargrove Motorsports, won.")).toContain("error:WRONG_TEAM");
  });
});

describe("fact checker: championships, statistics, dates", () => {
  const bio = () => ctx({ race: null }, { kind: "BIOGRAPHY", personId: "ab", raceId: null });
  it("checks champions and championship counts", () => {
    expect(codes("Dewey Hargrove won the 1987 championship.", bio(), "BIOGRAPHY")).toContain("error:WRONG_CHAMPION");
    expect(check("He won the 1987 championship.", bio(), "BIOGRAPHY").errors).toBe(0);
    expect(codes("1987 champion Dewey Hargrove returned.", bio(), "BIOGRAPHY")).toContain("error:WRONG_CHAMPION");
    expect(codes("Alton Brisco, a two-time champion, retired.", bio(), "BIOGRAPHY")).toContain("error:WRONG_CHAMPIONSHIP_COUNT");
    expect(codes("Brisco won the 1988 title.", bio(), "BIOGRAPHY")).toContain("error:CHAMPION_NOT_DECIDED");
    expect(check("Hargrove finished runner-up for the 1987 championship.", bio(), "BIOGRAPHY").errors).toBe(0);
  });
  it("checks typed statistics and suggests tokens", () => {
    expect(codes("Brisco retired with 4 career wins.", bio(), "BIOGRAPHY")).toContain("error:WRONG_STATISTIC");
    expect(codes("He won one race in 1987.", bio(), "BIOGRAPHY")).not.toContain("error:WRONG_STATISTIC");
    expect(codes("He scored three top-five finishes in 1987.", bio(), "BIOGRAPHY")).toContain("warning:TYPED_STATISTIC");
    expect(codes("He scored 2 poles in 1987.", bio(), "BIOGRAPHY")).toContain("error:WRONG_STATISTIC");
  });
  it("checks team affiliations against the results", () => {
    expect(codes("In 1987 he drove for Hargrove Motorsports.", bio(), "BIOGRAPHY")).toContain("error:WRONG_TEAM");
    expect(check("In 1987 he drove for Brisco Brothers Racing.", bio(), "BIOGRAPHY").errors).toBe(0);
  });
  it("does not take a points total for a year", () => {
    const art = ctx({ race: null }, { kind: "ARTICLE", date: "1984-10-13", relationCount: 1 });
    for (const t of ["Alton Brisco leads with 2033 points, 276 ahead of Dewey Hargrove.", "Alton Brisco, who led the standings coming in, is second with 1990.", "The top five: Alton Brisco 2033, Dewey Hargrove 1990."])
      expect(codes(t, art, "ARTICLE").filter((c) => /FUTURE_REFERENCE|ANACHRONISM/.test(c)), t).toEqual([]);
    expect(codes("Points will change in 2033.", art, "ARTICLE")).toContain("error:FUTURE_REFERENCE");
  });
  it("rejects references beyond the present and anachronisms", () => {
    expect(codes("He hopes to race in 1994.", bio(), "BIOGRAPHY")).toContain("error:FUTURE_REFERENCE");
    const art = ctx({ race: null }, { kind: "ARTICLE", date: "1980-05-01", relationCount: 1 });
    expect(codes("Looking back on the 1985 season.", art, "ARTICLE")).toContain("error:ANACHRONISM");
    expect(codes("Text.", ctx({ race: null }, { kind: "ARTICLE", date: null }), "ARTICLE")).toContain("error:NO_DATELINE");
    expect(codes("Text.", ctx({ race: null }, { kind: "ARTICLE", date: "1947-06-01" }), "ARTICLE")).toContain("error:OUTSIDE_TIMELINE");
    expect(codes("Text.", ctx({ race: null }, { kind: "ARTICLE", date: "1975-06-01", relationCount: 0 }), "ARTICLE")).toContain("warning:NO_RELATIONS");
  });
  it("reports broken tokens and links", () => {
    const tokens = new Map<string, ResolvedToken>([["{{wins driver:nobody}}", { ok: false, text: "", value: null, error: "No driver", deps: [] }]]);
    const r = checkContent({ kind: "BIOGRAPHY", title: "B", sections: { summary: "{{wins driver:nobody}} and {{wins driver: x}}" }, tokens }, { ...bio(), brokenLinks: ["/drivers/nobody"] });
    expect(r.issues.filter((i) => i.code === "BROKEN_TOKEN")).toHaveLength(2);
    expect(r.issues.map((i) => i.code)).toContain("BROKEN_LINK");
  });
  it("records the facts a text depends on", () => {
    const r = check("Brisco won.");
    expect(r.facts["race:r1:winner"]?.value).toBe("Alton Brisco");
    expect(r.facts["race:r1:top10"]?.value).toContain("2. Dewey Hargrove");
  });
});

describe("helpers", () => {
  it("parses numbers, ordinals and sentences", () => {
    expect(parseNumber("twenty-seven")).toBe(27);
    expect(parseNumber("12")).toBe(12);
    expect(parseOrdinal("third")).toBe(3);
    expect(parseOrdinal("22nd")).toBe(22);
    expect(sentences("He won. Then he lost! Next line\nNew para.")).toEqual(["He won.", "Then he lost!", "Next line", "New para."]);
  });
});
