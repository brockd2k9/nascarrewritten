import { describe, expect, it } from "vitest";
import { parsePointsRules, parsePositionList, positionPoints, positionTableRulesSchema } from "./points";

describe("points rules", () => {
  it("parses a comma/space separated position table", () => {
    expect(parsePositionList("175, 170 165;160")).toEqual([175, 170, 165, 160]);
    expect(parsePositionList("175, x")).toBeNull();
    expect(parsePositionList("  ")).toBeNull();
  });

  it("applies defaults", () => {
    const r = positionTableRulesSchema.parse({ positions: [10, 8, 6] });
    expect(r.beyondTable).toBe(0);
    expect(r.ledLapBonus).toBe(0);
    expect(r.tiebreakers).toEqual(["MOST_WINS", "BEST_FINISH_COUNTBACK"]);
  });

  it("rejects negative points and unknown tiebreakers", () => {
    expect(parsePointsRules("POSITION_TABLE", { positions: [-1] }).success).toBe(false);
    expect(parsePointsRules("POSITION_TABLE", { positions: [1], tiebreakers: ["COIN_FLIP"] }).success).toBe(false);
  });

  it("never turns an unknown finish into points", () => {
    const r = positionTableRulesSchema.parse({ positions: [10, 8], beyondTable: 1 });
    expect(positionPoints(r, 1)).toBe(10);
    expect(positionPoints(r, 2)).toBe(8);
    expect(positionPoints(r, 30)).toBe(1);
    expect(positionPoints(r, null)).toBeNull();
  });
});
