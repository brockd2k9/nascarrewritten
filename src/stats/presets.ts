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

/**
 * The Winston Cup points system (the 1975–2003 scale), with 190 points to the
 * winner instead of 175 (the owner's request, 2026-12-23). Second place 170,
 * then 5 fewer each place to 6th, 4 fewer to 11th and 3 fewer after that; +5
 * for leading a lap and +5 for leading the most. The scale reaches 1 point at
 * 54th; larger fields (the early years) get 1 point for every place below.
 * Disqualification, shortened races, the zero floor and ties follow the
 * universe's own rules (S1, S3, S5, S9).
 */
export const WINSTON_CUP_POINTS: PointsRules = {
  components: [
    {
      type: "POSITION_TABLE",
      positions: [190, ...Array.from({ length: 53 }, (_, i) => {
        const place = i + 2;
        return place <= 6 ? 180 - 5 * place : place <= 11 ? 174 - 4 * place : 163 - 3 * place;
      })],
      beyondTable: 1,
    },
    { type: "LED_LAP_BONUS", points: 5 },
    { type: "MOST_LAPS_LED_BONUS", points: 5 },
  ],
  disqualifiedEarnPoints: false,
  rounding: "NONE",
  zeroFloor: "RUNNING",
  minimumDistanceForPoints: 0.5,
  tiebreakers: ["MOST_WINS", "BEST_FINISH_COUNTBACK", "MOST_POLES"],
};
