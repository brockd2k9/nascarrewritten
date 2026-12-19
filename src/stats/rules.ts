import { z } from "zod";
import { TIEBREAKERS, positionTableRulesSchema, type Tiebreaker } from "@/lib/validation/points";

/**
 * Points rules (v2). A points system is an ordered list of reusable rule
 * components plus championship-wide settings. Each component type has one
 * handler in HANDLERS below; adding a historical rule means adding a schema
 * branch and a handler — nothing else in the engine changes.
 *
 * Nothing here assumes modern rules: every bonus is opt-in and zero unless
 * configured.
 */

const pts = z.number().min(0).max(100000);
const table = z.array(pts).min(1, "Enter at least one position value");

export const distanceBandSchema = z.object({
  minMiles: z.number().min(0),
  /** Inclusive upper bound; null = no upper limit. */
  maxMiles: z.number().min(0).nullable(),
  positions: table,
  beyondTable: pts.default(0),
});

export const componentSchema = z.discriminatedUnion("type", [
  /** Points by official finishing position. */
  z.object({ type: z.literal("POSITION_TABLE"), positions: table, beyondTable: pts.default(0) }),
  /** A different position table depending on the race's distance. */
  z.object({
    type: z.literal("DISTANCE_BANDS"),
    basis: z.enum(["SCHEDULED", "ACTUAL"]).default("SCHEDULED"),
    bands: z.array(distanceBandSchema).min(1, "Add at least one distance band"),
  }),
  /** Points for every lap completed. */
  z.object({ type: z.literal("LAPS_COMPLETED"), perLap: z.number().min(0).max(1000) }),
  /** Points for starting the race at all. */
  z.object({ type: z.literal("START_BONUS"), points: pts }),
  /** Bonus for the race winner on top of the table. */
  z.object({ type: z.literal("WIN_BONUS"), points: pts }),
  /** Bonus for leading at least one lap. */
  z.object({ type: z.literal("LED_LAP_BONUS"), points: pts }),
  /** Bonus for leading the most laps (all tied leaders receive it). */
  z.object({ type: z.literal("MOST_LAPS_LED_BONUS"), points: pts }),
  /** Bonus for the official pole winner. */
  z.object({ type: z.literal("POLE_BONUS"), points: pts }),
  /** Points by qualifying position (1st, 2nd, ...). */
  z.object({ type: z.literal("QUALIFYING_TABLE"), positions: table }),
]);

export type RuleComponent = z.infer<typeof componentSchema>;
export type ComponentType = RuleComponent["type"];

export const compositeRulesSchema = z.object({
  components: z.array(componentSchema).min(1, "Add at least one rule"),
  /** Do disqualified entries keep points for their classified position? */
  disqualifiedEarnPoints: z.boolean().default(false),
  /** Applied to each entry's total. */
  rounding: z.enum(["NONE", "ROUND", "FLOOR"]).default("NONE"),
  /**
   * Championship totals may not go below zero. RUNNING: the total is raised
   * back to zero whenever a penalty would take it below (later points build
   * from zero). FINAL: penalties accumulate freely; only the total shown is
   * never below zero. NONE: no floor.
   */
  zeroFloor: z.enum(["NONE", "RUNNING", "FINAL"]).default("NONE"),
  /**
   * A race stopped before this fraction of its scheduled distance pays no
   * points (0 = no minimum). NASCAR Rewritten: 0.5 (S5).
   */
  minimumDistanceForPoints: z.number().min(0).max(1).default(0),
  tiebreakers: z.array(z.enum(TIEBREAKERS)).default(["MOST_WINS", "BEST_FINISH_COUNTBACK"]),
});

export type PointsRules = z.infer<typeof compositeRulesSchema>;

export const COMPONENT_LABELS: Record<ComponentType, string> = {
  POSITION_TABLE: "Finishing position",
  DISTANCE_BANDS: "Finishing position (by race distance)",
  LAPS_COMPLETED: "Laps completed",
  START_BONUS: "Starting the race",
  WIN_BONUS: "Win bonus",
  LED_LAP_BONUS: "Led a lap",
  MOST_LAPS_LED_BONUS: "Led the most laps",
  POLE_BONUS: "Pole bonus",
  QUALIFYING_TABLE: "Qualifying position",
};

/**
 * Read stored rules of either format into v2. Phase 1 POSITION_TABLE rules
 * become an equivalent component list. Throws on invalid data — stored rules
 * were validated on save, so this indicates corruption.
 */
export function normalizeRules(kind: string, rules: unknown): PointsRules {
  if (kind === "POSITION_TABLE") {
    const r = positionTableRulesSchema.parse(rules);
    const components: RuleComponent[] = [{ type: "POSITION_TABLE", positions: r.positions, beyondTable: r.beyondTable }];
    if (r.ledLapBonus > 0) components.push({ type: "LED_LAP_BONUS", points: r.ledLapBonus });
    if (r.mostLapsLedBonus > 0) components.push({ type: "MOST_LAPS_LED_BONUS", points: r.mostLapsLedBonus });
    return { components, disqualifiedEarnPoints: r.disqualifiedEarnPoints, rounding: "NONE", zeroFloor: "NONE", minimumDistanceForPoints: 0, tiebreakers: r.tiebreakers };
  }
  return compositeRulesSchema.parse(rules);
}

/** What a handler may know about one entry in one race. Null = unknown. */
export interface PointsContext {
  finishPosition: number | null;
  qualifyingPosition: number | null;
  lapsCompleted: number | null;
  /** Effective laps led (null = unknown). */
  lapsLed: number | null;
  isWin: boolean;
  /** null = unknown whether this entry won the pole. */
  isPole: boolean | null;
  /** The recorded pole was decided by qualifying (only that pole earns the bonus). */
  poleByQualifying?: boolean;
  /** The pole is unrecorded and this car qualified 1st: the bonus is possible, not awarded. */
  poleCandidate?: boolean;
  /** Led ≥ 1 lap; null = not documented. Falls back to lapsLed when omitted. */
  ledLap?: boolean | null;
  /** null = the most-laps leader cannot be established. */
  ledMostLaps: boolean | null;
  /** Could have led the most laps (when it cannot be established). */
  mostLedCandidate?: boolean;
  scheduledDistanceMiles: number | null;
  actualDistanceMiles: number | null;
}

export interface PointsLine {
  rule: ComponentType;
  label: string;
  /** Confirmed points. null = could not be calculated because an input is unknown. */
  points: number | null;
  /** Further points this rule might give if undocumented facts were known (S10). */
  possible?: number;
  note?: string;
}

type Handler<T extends RuleComponent> = (c: T, ctx: PointsContext) => PointsLine;

function fromTable(positions: number[], beyond: number, pos: number) {
  return positions[pos - 1] ?? beyond;
}

const HANDLERS: { [K in ComponentType]: Handler<Extract<RuleComponent, { type: K }>> } = {
  POSITION_TABLE: (c, ctx) => ({
    rule: c.type,
    label: COMPONENT_LABELS[c.type],
    points: ctx.finishPosition === null ? null : fromTable(c.positions, c.beyondTable, ctx.finishPosition),
  }),
  DISTANCE_BANDS: (c, ctx) => {
    const label = COMPONENT_LABELS[c.type];
    const miles = c.basis === "ACTUAL" ? ctx.actualDistanceMiles : ctx.scheduledDistanceMiles;
    if (miles === null) return { rule: c.type, label, points: null, note: "Race distance unknown" };
    const band = c.bands.find((b) => miles >= b.minMiles && (b.maxMiles === null || miles <= b.maxMiles));
    if (!band) return { rule: c.type, label, points: 0, note: `No band covers ${miles} miles` };
    if (ctx.finishPosition === null) return { rule: c.type, label, points: null };
    return { rule: c.type, label, points: fromTable(band.positions, band.beyondTable, ctx.finishPosition) };
  },
  LAPS_COMPLETED: (c, ctx) => ({
    rule: c.type,
    label: COMPONENT_LABELS[c.type],
    points: ctx.lapsCompleted === null ? null : c.perLap * ctx.lapsCompleted,
  }),
  START_BONUS: (c) => ({ rule: c.type, label: COMPONENT_LABELS[c.type], points: c.points }),
  WIN_BONUS: (c, ctx) => ({ rule: c.type, label: COMPONENT_LABELS[c.type], points: ctx.isWin ? c.points : 0 }),
  // Bonuses are awarded only on documented facts. When the fact is not
  // documented the confirmed points are 0 and the bonus is shown as possible;
  // missing data is never treated as "did not happen" (S4, S10).
  LED_LAP_BONUS: (c, ctx) => {
    const led = ctx.ledLap !== undefined ? ctx.ledLap : ctx.lapsLed === null ? null : ctx.lapsLed > 0;
    const label = COMPONENT_LABELS[c.type];
    if (led === null) return { rule: c.type, label, points: 0, possible: c.points, note: "Lap leaders not fully documented" };
    return { rule: c.type, label, points: led ? c.points : 0 };
  },
  MOST_LAPS_LED_BONUS: (c, ctx) => {
    const label = COMPONENT_LABELS[c.type];
    if (ctx.ledMostLaps === null)
      return { rule: c.type, label, points: 0, possible: ctx.mostLedCandidate ? c.points : 0, note: "Most-laps leader cannot be established" };
    return { rule: c.type, label, points: ctx.ledMostLaps ? c.points : 0 };
  },
  POLE_BONUS: (c, ctx) => {
    const label = COMPONENT_LABELS[c.type];
    if (ctx.isPole === null) return { rule: c.type, label, points: 0, possible: ctx.poleCandidate ? c.points : 0, note: "Pole not recorded" };
    if (ctx.isPole && ctx.poleByQualifying === false) return { rule: c.type, label, points: 0, note: "Pole not decided by qualifying" };
    return { rule: c.type, label, points: ctx.isPole ? c.points : 0 };
  },
  QUALIFYING_TABLE: (c, ctx) => ({
    rule: c.type,
    label: COMPONENT_LABELS[c.type],
    points: ctx.qualifyingPosition === null ? null : (c.positions[ctx.qualifyingPosition - 1] ?? 0),
  }),
};

/** Round to cents to keep sums exact (per-lap rules produce fractions). */
export function cents(n: number) {
  return Math.round(n * 100) / 100;
}

export interface EntryPoints {
  /** Confirmed points; null when any rule could not be evaluated. */
  total: number | null;
  /** Confirmed plus possible points (S10); null when total is null. */
  max: number | null;
  lines: PointsLine[];
}

/** Points for one started, eligible entry. */
export function scoreEntry(rules: PointsRules, ctx: PointsContext, opts: { disqualified: boolean }): EntryPoints {
  if (opts.disqualified && !rules.disqualifiedEarnPoints) {
    return { total: 0, max: 0, lines: [{ rule: "POSITION_TABLE", label: "Disqualified — no points", points: 0 }] };
  }
  const lines = rules.components.map((c) => (HANDLERS[c.type] as Handler<RuleComponent>)(c, ctx));
  if (lines.some((l) => l.points === null)) return { total: null, max: null, lines };
  const round = (n: number) => (rules.rounding === "ROUND" ? Math.round(n) : rules.rounding === "FLOOR" ? Math.floor(n) : n);
  const total = round(cents(lines.reduce((s, l) => s + (l.points ?? 0), 0)));
  const max = round(cents(lines.reduce((s, l) => s + (l.points ?? 0) + (l.possible ?? 0), 0)));
  return { total, max, lines };
}

export type { Tiebreaker };

const list = (ns: number[]) => (ns.length > 8 ? `${ns.slice(0, 8).join(", ")} … (${ns.length} positions)` : ns.join(", "));

/** Plain-English description of a points system, for admin and public pages. */
export function describeRules(r: PointsRules): string[] {
  const out = r.components.map((c): string => {
    switch (c.type) {
      case "POSITION_TABLE":
        return `By finishing position: ${list(c.positions)}${c.beyondTable ? `; ${c.beyondTable} for each position beyond` : ""}.`;
      case "DISTANCE_BANDS":
        return `By finishing position, scaled by ${c.basis === "ACTUAL" ? "distance actually run" : "scheduled distance"}: ${c.bands
          .map((b) => `${b.minMiles}${b.maxMiles === null ? "+" : `–${b.maxMiles}`} mi → winner ${b.positions[0]}`)
          .join("; ")}.`;
      case "LAPS_COMPLETED":
        return `${c.perLap} point${c.perLap === 1 ? "" : "s"} per lap completed.`;
      case "START_BONUS":
        return `${c.points} points for starting.`;
      case "WIN_BONUS":
        return `${c.points}-point bonus for the winner.`;
      case "LED_LAP_BONUS":
        return `${c.points}-point bonus for leading a lap.`;
      case "MOST_LAPS_LED_BONUS":
        return `${c.points}-point bonus for leading the most laps.`;
      case "POLE_BONUS":
        return `${c.points}-point bonus for the pole winner.`;
      case "QUALIFYING_TABLE":
        return `By qualifying position: ${list(c.positions)}.`;
    }
  });
  if (r.disqualifiedEarnPoints) out.push("Disqualified cars keep points for their classified position.");
  if (r.rounding !== "NONE") out.push(r.rounding === "ROUND" ? "Totals rounded to the nearest point." : "Totals rounded down.");
  if (r.minimumDistanceForPoints > 0)
    out.push(`A race stopped before ${Math.round(r.minimumDistanceForPoints * 100)}% of its scheduled distance pays no points; past that it pays full points.`);
  if (r.zeroFloor === "RUNNING") out.push("Championship points never go below zero: a penalty larger than a driver's total leaves them at zero.");
  if (r.zeroFloor === "FINAL") out.push("Championship points are never shown below zero; penalties still count in full against later points.");
  return out;
}
