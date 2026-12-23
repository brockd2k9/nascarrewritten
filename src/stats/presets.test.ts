import { describe, expect, it } from "vitest";
import { WINSTON_CUP_POINTS } from "./presets";
import { compositeRulesSchema, scoreEntry, type PointsContext } from "./rules";

const at = (finishPosition: number, led = false, most = false) => {
  const ctx: PointsContext = { finishPosition, qualifyingPosition: null, lapsCompleted: 100, lapsLed: led ? 10 : 0, isWin: finishPosition === 1, isPole: false, ledMostLaps: most, scheduledDistanceMiles: 500, actualDistanceMiles: 500 };
  return scoreEntry(WINSTON_CUP_POINTS, ctx, { disqualified: false }).total;
};

describe("Winston Cup points with 190 to win", () => {
  it("is valid and follows the Winston Cup scale below the winner", () => {
    expect(compositeRulesSchema.parse(WINSTON_CUP_POINTS)).toEqual(WINSTON_CUP_POINTS);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((p) => at(p))).toEqual([190, 170, 165, 160, 155, 150, 146, 142, 138, 134, 130, 127, 124]);
    expect([20, 30, 40, 43, 53, 54, 55, 75].map((p) => at(p))).toEqual([103, 73, 43, 34, 4, 1, 1, 1]);
  });
  it("adds 5 for leading a lap and 5 more for leading the most", () => {
    expect([at(1, true), at(1, true, true), at(2, true, true)]).toEqual([195, 200, 180]);
  });
});
