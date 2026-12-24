import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RESEARCHED_CREW_CHIEFS, STARTER_CREW_CHIEFS, starterCrewChiefList } from "./crew-chiefs";

describe("the crew chief starter list", () => {
  it("every researched pairing has a person, a team, years in range and a source", () => {
    expect(RESEARCHED_CREW_CHIEFS.length).toBeGreaterThan(200);
    for (const s of RESEARCHED_CREW_CHIEFS) {
      const who = `${s.slug} ${s.startYear}`;
      expect(s.firstName && s.lastName && s.team, who).toBeTruthy();
      expect(s.slug, who).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(s.startYear, who).toBeGreaterThanOrEqual(1949);
      expect(s.endYear!, who).toBeGreaterThanOrEqual(s.startYear);
      expect(s.endYear!, who).toBeLessThanOrEqual(1991);
      expect(s.source, who).toMatch(/^Wikipedia[ ,]/);
    }
  });

  it("puts the hand-checked pairings first and never lists the same years twice", () => {
    const list = starterCrewChiefList();
    expect(list.slice(0, STARTER_CREW_CHIEFS.length)).toEqual(STARTER_CREW_CHIEFS);
    const seen = new Set<string>();
    for (const s of list) {
      for (let y = s.startYear; y <= s.endYear!; y++) {
        const key = `${s.slug}|${s.team}|${y}`;
        expect(seen.has(key), key).toBe(false);
        seen.add(key);
      }
    }
  });

  it("one slug is one name", () => {
    const names = new Map<string, string>();
    for (const s of starterCrewChiefList()) {
      const name = `${s.firstName} ${s.lastName}`;
      expect(names.get(s.slug) ?? name).toBe(name);
      names.set(s.slug, name);
    }
  });

  it("names teams that raced in those seasons", () => {
    const slug = (n: string) => n.toLowerCase().replace(/[.']/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const teams = new Map<number, Set<string>>();
    for (let y = 1949; y <= 1991; y++) {
      const file = `docs/canon/schedules/${y}.json`;
      if (!existsSync(file)) continue;
      const { races } = JSON.parse(readFileSync(file, "utf8")) as { races: { entries?: [string, string | null, string, string][] }[] };
      teams.set(y, new Set(races.flatMap((r) => (r.entries ?? []).map((e) => slug(e[1] ?? "")))));
    }
    for (const s of RESEARCHED_CREW_CHIEFS) expect(teams.get(s.startYear)?.has(s.team), `${s.team} ${s.startYear}`).toBe(true);
  });
});
