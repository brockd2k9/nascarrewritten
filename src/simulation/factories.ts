/**
 * Manufacturers entering or leaving the sport in this universe (the owner's
 * request, 2026-12-22): a factory program enters or withdraws. Only real
 * manufacturers from the register, and only as approved proposals.
 */

/** Factory programs as such begin in the early 1950s (Hudson's backing of its drivers). */
export const FACTORY_ERA = 1951;

/** Rating points a factory program adds to (or a withdrawal takes from) its make. */
export const FACTORY_EFFECT: Record<string, number> = { enginePerformance: 4, strength: 4, reliability: 3 };

export interface FactoryChangeRow { year: number; move: "ENTER" | "WITHDRAW" }

/** The make's state in `year` in this universe: the latest change up to it, or null (as in history). */
export function factoryState(changes: FactoryChangeRow[], year: number): { move: "ENTER" | "WITHDRAW"; since: number } | null {
  const latest = changes.filter((c) => c.year <= year).sort((a, b) => b.year - a.year)[0];
  return latest ? { move: latest.move, since: latest.year } : null;
}

/** The rating changes for a make in `year` (empty when it is as in history). */
export function factoryDeltas(changes: FactoryChangeRow[], year: number): Record<string, number> {
  const s = factoryState(changes, year);
  if (!s) return {};
  const sign = s.move === "ENTER" ? 1 : -1;
  return Object.fromEntries(Object.entries(FACTORY_EFFECT).map(([k, v]) => [k, sign * v]));
}

/** The chance a factory withdraws this offseason. */
export function withdrawChance(m: { endsBefore: boolean; inUniverseProgram: boolean; form: number; starts: number; regular: number; wins: number }): number {
  if (m.endsBefore) return 1;
  if (m.starts < m.regular) return 0;
  if (m.inUniverseProgram) return m.form < 35 ? 0.45 : m.form < 45 ? 0.2 : 0;
  return m.wins === 0 && m.form < 30 ? 0.15 : 0;
}

/** The chance a factory enters (or returns) this offseason. */
export function enterChance(m: { raced: boolean; form: number; wins: number; starts: number; regular: number; withdrawnFor: number | null }): number {
  if (m.withdrawnFor != null) return m.withdrawnFor >= 2 ? (m.raced && m.form >= 50 ? 0.3 : 0.15) : 0;
  if (!m.raced) return 0.15;
  if (m.starts < m.regular) return 0;
  return m.wins >= 2 && m.form >= 60 ? 0.35 : m.wins >= 1 && m.form >= 50 ? 0.15 : 0;
}
