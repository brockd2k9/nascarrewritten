import { describe, expect, it } from "vitest";
import { judgeArticle, type ArticleFacts } from "@/lib/article-year";

const a = (o: Partial<ArticleFacts>): ArticleFacts => ({ id: "x", title: "T", slug: null, inUniverseDate: null, seasonYear: null, raceYear: null, ...o });
const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("judgeArticle", () => {
  it("dates an article by its dateline", () => {
    expect(judgeArticle(a({ inUniverseDate: d("1987-02-15") }), 1987, 1991)).toMatchObject({ action: "DELETE", year: 1987 });
    expect(judgeArticle(a({ inUniverseDate: d("1991-12-31") }), 1987, 1991)).toMatchObject({ action: "DELETE", year: 1991 });
    expect(judgeArticle(a({ inUniverseDate: d("1986-12-31") }), 1987, 1991)).toEqual({ action: "KEEP" });
    expect(judgeArticle(a({ inUniverseDate: d("1992-01-01") }), 1987, 1991)).toEqual({ action: "KEEP" });
  });

  it("falls back to the attached season or race", () => {
    expect(judgeArticle(a({ seasonYear: 1989 }), 1987, 1991)).toMatchObject({ action: "DELETE", year: 1989, basis: "attached season" });
    expect(judgeArticle(a({ raceYear: 1990 }), 1987, 1991)).toMatchObject({ action: "DELETE", basis: "attached race" });
    expect(judgeArticle(a({ seasonYear: 1975 }), 1987, 1991)).toEqual({ action: "KEEP" });
  });

  it("never deletes what it cannot date with certainty", () => {
    expect(judgeArticle(a({}), 1987, 1991).action).toBe("AMBIGUOUS");
    expect(judgeArticle(a({ inUniverseDate: d("1992-01-10"), seasonYear: 1991 }), 1987, 1991).action).toBe("AMBIGUOUS");
    expect(judgeArticle(a({ inUniverseDate: d("1988-01-10"), raceYear: 1986 }), 1987, 1991).action).toBe("AMBIGUOUS");
    expect(judgeArticle(a({ seasonYear: 1991, raceYear: 1992 }), 1987, 1991).action).toBe("AMBIGUOUS");
  });
});
