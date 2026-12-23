import { describe, expect, it } from "vitest";
import { RESEARCHED_SPONSORS, STARTER_SPONSORS, sponsorSlug, starterSponsorList } from "./sponsors";

describe("the sponsor starter list", () => {
  it("every researched sponsor has a name, a year in range and a source", () => {
    for (const s of RESEARCHED_SPONSORS) {
      expect(sponsorSlug(s.name), s.name).not.toBe("");
      expect(s.firstYear, s.name).toBeGreaterThanOrEqual(1949);
      expect(s.firstYear, s.name).toBeLessThanOrEqual(2025);
      expect(s.source, s.name).toMatch(/^Wikipedia \(/);
    }
  });

  it("puts the hand-checked ten first and lists each name once", () => {
    const list = starterSponsorList();
    expect(list.slice(0, STARTER_SPONSORS.length)).toEqual(STARTER_SPONSORS);
    const slugs = list.map((s) => sponsorSlug(s.name));
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});
