/**
 * Rule changes and tracks entering or leaving the schedule in this universe
 * (the owner's request, 2026-12-22). Proposals only; the owner approves.
 */

/** A limit on a dominant make, for one season: rating points off its engines and strength. */
export const MAKE_LIMIT_EFFECT: Record<string, number> = { enginePerformance: -5, strength: -3 };
/** Each parity rule makes equipment count this much less (era equipment weight, %), down to a floor. */
export const PARITY_STEP = 5;
export const PARITY_FLOOR = 10;

export interface RuleRow { kind: "MAKE_LIMIT" | "PARITY" | "POINTS_SYSTEM"; year: number; endYear: number | null; manufacturerId: string | null }

const inForce = (r: RuleRow, year: number) => r.year <= year && (r.endYear == null || r.endYear >= year);

/** Rating changes for a make in `year` from rule limits in force. */
export function makeLimitDeltas(rules: RuleRow[], makeId: string, year: number): Record<string, number> {
  const n = rules.filter((r) => r.kind === "MAKE_LIMIT" && r.manufacturerId === makeId && inForce(r, year)).length;
  return n ? Object.fromEntries(Object.entries(MAKE_LIMIT_EFFECT).map(([k, v]) => [k, v * Math.min(n, 2)])) : {};
}

/** The era's equipment weight once the parity rules in force are applied. */
export function parityWeight(weight: number, rules: RuleRow[], year: number): number {
  const n = rules.filter((r) => r.kind === "PARITY" && inForce(r, year)).length;
  return n ? Math.max(PARITY_FLOOR, Math.min(weight, weight - n * PARITY_STEP)) : weight;
}

/** The date a track's race would fall on in `year`: the same day of the year as its reference race, moved off days already taken. */
export function scheduleDate(ref: string, year: number, taken: string[]): string {
  const d = new Date(`${year}${ref.slice(4)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return `${year}-07-04`;
  const busy = new Set(taken);
  while (busy.has(d.toISOString().slice(0, 10))) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
