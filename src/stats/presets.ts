import type { PointsRules } from "./rules";

/**
 * Points systems defined by the administrator, kept in code so they can be
 * created in the admin (Points systems → new) or by import exactly as
 * written. Not archive data: nothing here is entered until a season uses it.
 */

/**
 * The NASCAR Rewritten finishing-points system (administrator's rules,
 * December 2026): 100-90-80…10 for the top ten, nothing below; 5 for the
 * official pole winner; 1 for leading a lap; 1 more for leading the most
 * laps. Championship points never go below zero.
 *
 * Settings still awaiting the administrator's decision (docs/canon/
 * scoring-decisions.md) are left at the engine defaults and marked here:
 *   - disqualifiedEarnPoints (S3)        - tiebreakers (S1)
 *   - zeroFloor RUNNING vs FINAL (S9)    - tied most-laps-led (S2: all tied leaders receive it today)
 */
export const NASCAR_REWRITTEN_POINTS: PointsRules = {
  components: [
    { type: "POSITION_TABLE", positions: [100, 90, 80, 70, 60, 50, 40, 30, 20, 10], beyondTable: 0 },
    { type: "POLE_BONUS", points: 5 },
    { type: "LED_LAP_BONUS", points: 1 },
    { type: "MOST_LAPS_LED_BONUS", points: 1 },
  ],
  disqualifiedEarnPoints: false,
  rounding: "NONE",
  zeroFloor: "RUNNING",
  tiebreakers: ["MOST_WINS", "BEST_FINISH_COUNTBACK"],
};
