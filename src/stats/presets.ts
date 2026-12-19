import type { PointsRules } from "./rules";

/**
 * Points systems defined by the administrator, kept in code so they can be
 * created in the admin (Points systems → new) or by import exactly as
 * written. Not archive data: nothing here is entered until a season uses it.
 */

/**
 * The NASCAR Rewritten points system (administrator's rules, December 2026;
 * scoring decisions S1–S10 approved December 19, 2026 — see
 * docs/canon/scoring-decisions.md):
 *   - 100-90-80…10 for the top ten, nothing below.
 *   - +5 for a pole won by qualifying and officially recorded; never inferred
 *     from qualifying order, never passed on, nothing for points/draw poles (S4).
 *   - +1 to every driver documented as leading a lap, even with no lap count;
 *     +1 more to every driver tied for most laps led, only when that can be
 *     established (S2, S10). Unknown bonuses are shown as possible, never
 *     confirmed, and missing lap-leader data is never read as zero.
 *   - Disqualification forfeits everything (S3).
 *   - A race pays full points once half its scheduled distance is run (S5).
 *   - Points never go below zero, applied as penalties happen (S9).
 *   - Ties: wins, then best-finish countback, then poles; a tie for the
 *     title is flagged for an administrator ruling (S1).
 * Owners use the same system (S6), scored per owner + car number (S7).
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
  minimumDistanceForPoints: 0.5,
  tiebreakers: ["MOST_WINS", "BEST_FINISH_COUNTBACK", "MOST_POLES"],
};
