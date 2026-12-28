/**
 * The public site tells the universe's history as history: nothing on it
 * says a race or season was "simulated" (the administrator's rule of
 * December 28, 2026: "Saying simulated removes peoples suspense of
 * reality"). The admin side still speaks of simulations. Pure.
 */

/** Matches simulation wording that must not appear in public text. */
export const SIMULATION_WORDING = /simulat/i;

/** The text without its simulation wording: "(simulated)" notes go, "simulated races" become "races". */
export function withoutSimulationWording(text: string): string;
export function withoutSimulationWording(text: string | null): string | null;
export function withoutSimulationWording(text: string | null): string | null {
  if (text == null || !SIMULATION_WORDING.test(text)) return text;
  return text
    .replace(/[ \t]*\((?:an?\s+|the\s+)?(?:race\s+)?simulat[^)]*\)/gi, "")
    .replace(/\bSimulated\s+([a-z])/g, (_, c: string) => c.toUpperCase())
    .replace(/\bsimulated\s+/gi, "")
    .replace(/[ \t]+([:;,.])/g, "$1")
    .replace(/:\./g, ":")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

/** Every string in a JSON value without its simulation wording (article sections). */
export function jsonWithoutSimulationWording<T>(value: T): T {
  if (typeof value === "string") return withoutSimulationWording(value) as T;
  if (Array.isArray(value)) return value.map((v) => jsonWithoutSimulationWording(v)) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, jsonWithoutSimulationWording(v)])) as T;
  return value;
}
