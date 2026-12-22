import { describe, expect, it } from "vitest";
import { deathRipples, relationTo, STARTER_FAMILY_LINKS } from "./ripples";

const lee = { personId: "lee", name: "Lee Petty", year: 1956 };

describe("ripple effects of a death", () => {
  it("asks about the team the driver owned, with the family taking over as options", () => {
    const [team] = deathRipples({ ...lee, teams: [{ id: "pe", name: "Petty Enterprises" }], relatives: [{ id: "rp", name: "Richard Petty", relation: "child", alive: true, entryYears: [1958] }] }).filter((q) => q.subjectTeamId);
    expect(team).toMatchObject({ year: 1957, title: "What happens to Petty Enterprises after Lee Petty's death?", connection: "Lee Petty owned Petty Enterprises." });
    expect(team!.options.map((o) => o.key)).toEqual(["family:rp", "close", "later"]);
    expect(team!.options[0]).toMatchObject({ label: "Richard Petty (Lee Petty's child) takes over the team from 1957", change: { lineup: "SELL", season: 1957, teamId: "pe", buyerId: "rp" }, kind: "TEAM_SALE" });
    expect(team!.options[1]!.change).toEqual({ lineup: "CLOSE", season: 1957, teamId: "pe" });
    expect(team!.options[2]!.change).toBeNull();
  });

  it("a relative who has not raced yet: the question waits for the debut season", () => {
    const q = deathRipples({ ...lee, teams: [], relatives: [{ id: "rp", name: "Richard Petty", relation: "child", alive: true, entryYears: [1960, 1958, 1959] }] })[0]!;
    expect(q).toMatchObject({ year: 1958, subjectPersonId: "rp", title: "Does Richard Petty still race after Lee Petty's death?" });
    expect(q.options.map((o) => [o.key, o.change])).toEqual([
      ["as-history", null],
      ["delay", { lineup: "SIT_OUT", season: 1958, driverId: "rp" }],
      ["never", { lineup: "RETIRE", season: 1958, driverId: "rp" }],
    ]);
    // Debut not known: asked for the next season, without a delay option.
    const unknown = deathRipples({ ...lee, teams: [], relatives: [{ id: "mp", name: "Maurice Petty", relation: "child", alive: true, entryYears: [] }] })[0]!;
    expect(unknown.year).toBe(1957);
    expect(unknown.options.map((o) => o.key)).toEqual(["as-history", "never"]);
  });

  it("a relative already racing: races on, steps away (if entered next season) or retires", () => {
    const q = deathRipples({ ...lee, teams: [], relatives: [{ id: "x", name: "A Brother", relation: "sibling", alive: true, entryYears: [1955, 1957] }] })[0]!;
    expect(q.year).toBe(1957);
    expect(q.options.map((o) => o.key)).toEqual(["as-history", "sit-out", "retire"]);
    const noEntries = deathRipples({ ...lee, teams: [], relatives: [{ id: "x", name: "A Brother", relation: "sibling", alive: true, entryYears: [1955] }] })[0]!;
    expect(noEntries.options.map((o) => o.key)).toEqual(["as-history", "retire"]);
  });

  it("the dead are not asked about and cannot take over", () => {
    const qs = deathRipples({ ...lee, teams: [{ id: "t", name: "T" }], relatives: [{ id: "x", name: "Gone", relation: "sibling", alive: false, entryYears: [1950] }] });
    expect(qs).toHaveLength(1);
    expect(qs[0]!.options.map((o) => o.key)).toEqual(["close", "later"]);
    expect(deathRipples({ ...lee, teams: [], relatives: [] })).toEqual([]);
  });

  it("relations and the starter families", () => {
    expect(relationTo("PARENT_OF", true)).toBe("child");
    expect(relationTo("PARENT_OF", false)).toBe("parent");
    expect(relationTo("SIBLING_OF", true)).toBe("sibling");
    expect(STARTER_FAMILY_LINKS.find((l) => l.b === "richard-petty")).toMatchObject({ a: "lee-petty", type: "PARENT_OF" });
    expect(new Set(STARTER_FAMILY_LINKS.map((l) => `${l.a}|${l.b}`)).size).toBe(STARTER_FAMILY_LINKS.length);
  });
});
