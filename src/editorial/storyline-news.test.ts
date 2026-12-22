import { describe, expect, it } from "vitest";
import { storylineArticle, type StoryInput } from "./storyline-news";

const story = (over: Partial<StoryInput> = {}): StoryInput => ({
  id: "s1",
  kind: "RIVALRY",
  title: "Bill Snowden vs. Bill Blair",
  summary: "Bill Snowden and Bill Blair made contact 2 times in 1949. An on-track rivalry only: nothing about the drivers' personal relationship is implied.",
  startYear: 1949,
  endYear: null,
  beats: [
    { year: 1950, title: "Head to head at Martinsville", description: "Blair finished ahead", raceText: "Martinsville Speedway, May 21, 1950" },
    { year: 1949, title: "Contact, 2 times, 1949", description: "Occoneechee Speedway, lap 85: contact (a simulated racing incident).\nMartinsville Speedway, lap 59: contact (a simulated racing incident).", raceText: null },
  ],
  relations: [{ personId: "p1" }, { personId: "p2" }],
  date: "1950-05-21",
  slugHint: "storyline-x",
  ...over,
});

describe("the news article of an approved storyline", () => {
  it("tells the summary and the beats in order, without the administrators' wording", () => {
    const d = storylineArticle(story())!;
    expect(d).toMatchObject({ key: "storyline:s1", kind: "ARTICLE", title: "Bill Snowden vs. Bill Blair", subtitle: "Since 1949", category: "FEATURE", tags: ["storyline", "rivalry"], date: "1950-05-21", relations: [{ personId: "p1" }, { personId: "p2" }] });
    expect(d.sections.body).toBe(
      [
        "Bill Snowden and Bill Blair made contact 2 times in 1949.",
        "**1949.** Contact, 2 times, 1949. Occoneechee Speedway, lap 85: contact. Martinsville Speedway, lap 59: contact.",
        "**1950.** Head to head at Martinsville. Blair finished ahead. (Martinsville Speedway, May 21, 1950.)",
      ].join("\n\n"),
    );
    expect(d.sections.body).not.toMatch(/simulated|nothing about|implied/);
  });

  it("does not repeat the race when the beat already names its track", () => {
    const d = storylineArticle(story({ beats: [{ year: 1949, title: "First win", description: "Won at Occoneechee Speedway on August 7, 1949.", raceText: "Occoneechee Speedway, August 7, 1949", trackName: "Occoneechee Speedway" }] }))!;
    expect(d.sections.body).toMatch(/Won at Occoneechee Speedway on August 7, 1949\.$/);
  });

  it("names a closed thread's span, and writes nothing for an empty storyline", () => {
    const d = storylineArticle(story({ kind: "STORYLINE", endYear: 1949, beats: [story().beats[1]!] }))!;
    expect(d.subtitle).toBe("1949");
    expect(d.tags).toEqual(["storyline"]);
    expect(d.sections.body).toMatch(/The thread closed in 1949\.$/);
    expect(storylineArticle(story({ summary: null, beats: [] }))).toBeNull();
  });
});
