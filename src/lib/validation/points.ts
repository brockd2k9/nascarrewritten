import { z } from "zod";

/**
 * Points-system rules. A points system is data (PointsSystem.rules JSON);
 * the statistics engine (Phase 2) interprets it. Every stored rules object
 * must pass `pointsRulesSchema` for its `kind`.
 */

export const TIEBREAKERS = [
  "MOST_WINS",
  "BEST_FINISH_COUNTBACK", // most 2nds, then 3rds, ...
  "MOST_TOP5",
  "MOST_TOP10",
  "MOST_POLES",
  "MOST_LAPS_LED",
] as const;
export type Tiebreaker = (typeof TIEBREAKERS)[number];

export const TIEBREAKER_LABELS: Record<Tiebreaker, string> = {
  MOST_WINS: "Most wins",
  BEST_FINISH_COUNTBACK: "Best finishes countback (most 2nds, 3rds…)",
  MOST_TOP5: "Most top-5 finishes",
  MOST_TOP10: "Most top-10 finishes",
  MOST_POLES: "Most poles",
  MOST_LAPS_LED: "Most laps led",
};

export const positionTableRulesSchema = z.object({
  /** Points for finishing 1st, 2nd, 3rd... */
  positions: z.array(z.number().int().min(0).max(10000)).min(1, "Enter at least one position value"),
  /** Points for any classified finish beyond the table. */
  beyondTable: z.number().int().min(0).max(10000).default(0),
  /** Bonus for leading at least one lap. */
  ledLapBonus: z.number().int().min(0).max(10000).default(0),
  /** Bonus for leading the most laps (all tied leaders receive it). */
  mostLapsLedBonus: z.number().int().min(0).max(10000).default(0),
  /** Do disqualified entries keep points for their classified position? */
  disqualifiedEarnPoints: z.boolean().default(false),
  /** Ordered tiebreakers for equal totals. */
  tiebreakers: z.array(z.enum(TIEBREAKERS)).default(["MOST_WINS", "BEST_FINISH_COUNTBACK"]),
});

export type PositionTableRules = z.infer<typeof positionTableRulesSchema>;

export const pointsRulesSchemaByKind = {
  POSITION_TABLE: positionTableRulesSchema,
} as const;

export type PointsKind = keyof typeof pointsRulesSchemaByKind;

export function parsePointsRules(kind: PointsKind, rules: unknown) {
  return pointsRulesSchemaByKind[kind].safeParse(rules);
}

/** "175, 170, 165" -> [175, 170, 165]. Returns null on any non-integer. */
export function parsePositionList(text: string): number[] | null {
  const parts = text
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : NaN));
  return nums.some((n) => Number.isNaN(n)) ? null : nums;
}

/**
 * Points for one classified finish under a position table — pure and shared
 * with the Phase 2 engine. Returns null when the finish position is unknown.
 */
export function positionPoints(rules: PositionTableRules, finishPosition: number | null): number | null {
  if (finishPosition === null) return null;
  return rules.positions[finishPosition - 1] ?? rules.beyondTable;
}
