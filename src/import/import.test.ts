import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { detectDelimiter, parseCsv, toCsv } from "./csv";
import { matchLayout, matchMake, matchPerson, matchTeam } from "./match";
import { givenNamesCompatible, nameParts, parsePersonName, fullKey } from "./names";
import { buildPlan, emptyDecisions } from "./plan";
import { applyMapping, autoMap, bundleFromJson, IMPORT_TYPE_BY_ID, IMPORT_TYPES } from "./registry";
import { csvTemplate, SEASON_TEMPLATE, templateFile } from "./templates";
import type { World, WPerson } from "./world";

/** Pure import-library tests (no database). The DB-backed walkthrough is import.dbtest.ts. */

const person = (id: string, first: string, last: string, extra: Partial<WPerson> = {}): WPerson => ({
  id, slug: `${first}-${last}`.toLowerCase(), firstName: first, middleName: null, lastName: last, suffix: null, nickname: null, birthYear: null, aliases: [], ...extra,
});
const PEOPLE = [
  person("p1", "Richard", "Petty", { middleName: "Lee", birthYear: 1937 }),
  person("p2", "Lee", "Petty", { birthYear: 1914 }),
  person("p3", "Bobby", "Allison", { aliases: ["Robert Allison"] }),
  person("p4", "Donnie", "Allison"),
];
const emptyWorld = (): World => ({
  currentYear: 1992, currentDate: "1992-02-01", premierSeriesId: "s1",
  people: [], teams: [], tracks: [], makes: [], seasons: [], pointsSystems: [], races: [],
});

describe("csv", () => {
  it("detects delimiters and parses quoted fields", () => {
    expect(detectDelimiter("a;b;c\n1;2;3")).toBe(";");
    expect(detectDelimiter("a\tb\n1\t2")).toBe("\t");
    const t = parseCsv('Fin,Driver,Note\n1,"Petty, Richard","said ""hi""\nthen left"\n');
    expect(t.headers).toEqual(["Fin", "Driver", "Note"]);
    expect(t.rows[0]).toEqual(["1", "Petty, Richard", 'said "hi"\nthen left']);
  });
  it("round-trips through toCsv", () => {
    const text = toCsv(["a", "b"], [["x,y", 2], [null, 'q"']]);
    const t = parseCsv(text);
    expect(t.rows).toEqual([["x,y", "2"], ["", 'q"']]);
  });
});

describe("names", () => {
  it("reads every common way of writing a name to the same key", () => {
    const k = fullKey(parsePersonName("Richard Petty"));
    expect(fullKey(parsePersonName("Petty, Richard"))).toBe(k);
    expect(fullKey(parsePersonName("RICHARD  PETTY"))).toBe(k);
    expect(nameParts("Petty, Richard Lee")).toMatchObject({ firstName: "Richard", middleName: "Lee", lastName: "Petty" });
    expect(nameParts("Buck Baker Jr.")).toMatchObject({ lastName: "Baker", suffix: "Jr." });
  });
  it("knows diminutives", () => {
    expect(givenNamesCompatible("bobby", "robert")).toBe(true);
    expect(givenNamesCompatible("ray", "raymond")).toBe(true);
    expect(givenNamesCompatible("bobby", "donnie")).toBe(false);
  });
});

describe("matching", () => {
  it("auto-matches only exact, unique names and aliases", () => {
    expect(matchPerson("Petty, Richard", PEOPLE)).toMatchObject({ status: "matched", autoId: "p1" });
    expect(matchPerson("Robert Allison", PEOPLE)).toMatchObject({ status: "matched", autoId: "p3" });
    expect(matchPerson("Richard Lee Petty", PEOPLE)).toMatchObject({ status: "matched", autoId: "p1" });
    // Written without the recorded middle name: a formatting variant, unique here.
    expect(matchPerson("Petty, Richard", PEOPLE)).toMatchObject({ status: "matched", autoId: "p1" });
  });
  it("offers uncertain matches without merging them", () => {
    // A middle name the record does not hold, or a suffix, is never assumed.
    expect(matchPerson("Richard Lee Petty Sr.", PEOPLE).autoId).toBeNull();
    expect(matchPerson("Lee Arnold Petty", PEOPLE).autoId).toBeNull();
    const mid = matchPerson("Bob Allison", PEOPLE);
    expect(mid.autoId).toBeNull();
    expect(mid.candidates[0]?.id).toBe("p3");
    expect(mid.candidates.some((c) => c.id === "p4")).toBe(false);
    expect(matchPerson("B. Allison", PEOPLE).candidates.map((c) => c.id)).toEqual(["p3"]);
  });
  it("refuses an exact name whose birth year conflicts", () => {
    const r = matchPerson("Richard Petty", PEOPLE, { birthYear: 1957 });
    expect(r.autoId).toBeNull();
    expect(r.candidates[0]?.id).toBe("p1");
  });
  it("matches teams, makes (with aliases) and layouts by year", () => {
    const teams = [{ id: "t1", slug: "petty-enterprises", name: "Petty Enterprises", names: [] }];
    expect(matchTeam("Petty Enterprises", teams).autoId).toBe("t1");
    expect(matchTeam("Petty Enterprise Racing", teams).autoId).toBeNull();
    const makes = [{ id: "m1", slug: "chevrolet", name: "Chevrolet", models: [] }];
    expect(matchMake("Chevy", makes).autoId).toBe("m1");
    const layouts = [
      { id: "l1", trackId: "x", name: "Old oval", lengthMiles: 1.5, validFrom: 1950, validTo: 1969 },
      { id: "l2", trackId: "x", name: "New oval", lengthMiles: 1.366, validFrom: 1970, validTo: null },
    ];
    expect(matchLayout(null, layouts, 1975).autoId).toBe("l2");
    expect(matchLayout(null, layouts, 1960).autoId).toBe("l1");
  });
});

describe("registry and templates", () => {
  it("auto-maps loose header spellings", () => {
    const results = IMPORT_TYPE_BY_ID.get("results")!;
    const m = autoMap(results, ["Yr", "Race", "Fin", "St", "Driver", "Car #", "Laps Led", "Mystery"]);
    expect(m).toMatchObject({ Yr: "season", Fin: "finish", St: "start", Driver: "driver" });
    expect(m.Mystery ?? "").toBe("");
  });
  it("converts rows into a bundle and reports unreadable values", () => {
    const results = IMPORT_TYPE_BY_ID.get("results")!;
    const headers = ["Season", "Race", "Round", "Fin", "Driver", "Laps"];
    const rows = applyMapping(headers, [["1975", "Test 200", "1", "1", "A Driver", "200"], ["1975", "Test 200", "1", "two", "B Driver", "x"]], autoMap(results, headers));
    const { bundle, issues } = results.toBundle!(rows, "r.csv");
    expect(bundle.races).toHaveLength(1);
    expect(bundle.races[0]!.entries.length).toBeGreaterThanOrEqual(1);
    expect(issues.some((i) => i.level === "error")).toBe(true);
  });
  it("lap leaders without a lap count are accepted as 'led at least one lap', with an optional most-laps leader", () => {
    const leaders = IMPORT_TYPE_BY_ID.get("lap_leaders")!;
    const headers = ["Season", "Race", "Driver", "Laps led", "From lap", "Most laps"];
    const rows = applyMapping(headers, [["1949", "1", "A Driver", "", "", "yes"], ["1949", "1", "B Driver", "", "", ""], ["1949", "1", "C Driver", "", "12", ""]], autoMap(leaders, headers));
    const { bundle, issues } = leaders.toBundle!(rows, "l.csv");
    const ls = bundle.races[0]!.lapLeaders;
    expect(ls.map((l) => [l.driver, l.lapsLed, l.mostLaps])).toEqual([["A Driver", null, true], ["B Driver", null, null]]);
    expect(issues.filter((i) => i.level === "error")).toHaveLength(1); // C: from lap without to lap
  });
  it("has a CSV template for every row type and a valid season template", () => {
    for (const t of IMPORT_TYPES.filter((t) => t.fields.length)) {
      const csv = csvTemplate(t);
      expect(parseCsv(csv).headers.length).toBeGreaterThan(0);
      expect(templateFile(`${t.id}.csv`)).not.toBeNull();
      expect(templateFile(`${t.id}.json`)).not.toBeNull();
    }
    const { issues } = bundleFromJson(SEASON_TEMPLATE, "season.json");
    expect(issues.filter((i) => i.level === "error")).toEqual([]);
  });
});

describe("plan (validation, nothing written)", () => {
  const fixture = JSON.parse(readFileSync("e2e/fixtures/import/test-season-1987.json", "utf8"));
  it("plans the fictional 1987 season as new records with no errors", () => {
    const { bundle, issues } = bundleFromJson(fixture, "season.json");
    expect(issues.filter((i) => i.level === "error")).toEqual([]);
    const plan = buildPlan(bundle, emptyWorld(), emptyDecisions());
    expect(plan.issues.filter((i) => i.level === "error")).toEqual([]);
    expect(plan.races).toHaveLength(3);
    expect(plan.unresolved).toBe(0);
    expect(plan.refs.filter((r) => r.kind === "person").every((r) => r.resolution?.action === "create")).toBe(true);
  });
  it("flags impossible results as errors, never missing information", () => {
    const bad = structuredClone(fixture);
    const race = bad.races[0];
    race.entries[1].finish = race.entries[0].finish; // duplicate finish
    race.entries[0].laps = race.actualLaps + 50; // more laps than were run
    race.entries[2].laps = null; // unknown: a note, never an error
    const { bundle: ok } = bundleFromJson(fixture, "season.json");
    expect(buildPlan(ok, emptyWorld(), emptyDecisions()).issues.some((i) => i.code === "MISSING_INFO")).toBe(false);
    const { bundle } = bundleFromJson(bad, "season.json");
    const plan = buildPlan(bundle, emptyWorld(), emptyDecisions());
    const codes = plan.issues.filter((i) => i.level === "error").map((i) => i.code);
    expect(codes).toContain("DUPLICATE_FINISH");
    expect(codes).toContain("IMPOSSIBLE_LAPS");
    expect(plan.issues.find((i) => i.code === "MISSING_INFO")?.level ?? "info").not.toBe("error");
  });
  it("finds probable duplicates inside one import", () => {
    const { bundle } = bundleFromJson({
      seasons: [{ year: 1975 }],
      races: [{ season: 1975, round: 1, name: "R", track: "T", entries: [{ finish: 1, driver: "Raymond Hale" }, { finish: 2, driver: "Ray Hale" }] }],
    }, "x.json");
    const plan = buildPlan(bundle, emptyWorld(), emptyDecisions());
    const people = plan.refs.filter((r) => r.kind === "person");
    expect(people.some((r) => r.incomingDuplicates.length > 0 && r.resolution === null)).toBe(true);
    expect(plan.unresolved).toBeGreaterThan(0);
  });
});
