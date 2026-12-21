import type { SimEvent } from "./types";

/**
 * The archive's caution rows for a simulated race. A caution thrown on lap L
 * runs laps L+1…L+n (the simulator's own counting), so its laps are clipped
 * at the finish: a caution on the final lap runs none, and one that ends the
 * race has no green-flag lap. The clipped laps add up to the race's caution
 * laps.
 */
export function cautionRows(events: SimEvent[], actualLaps: number) {
  return events
    .filter((e) => e.type === "CAUTION")
    .map((e, i) => {
      const planned = typeof e.effects.laps === "number" ? e.effects.laps : null;
      const laps = planned == null ? null : Math.max(0, Math.min(planned, actualLaps - e.lap));
      return {
        number: i + 1,
        startLap: e.lap,
        laps,
        greenLap: planned != null && laps === planned && e.lap + planned < actualLaps ? e.lap + planned : null,
        reason: typeof e.context.reason === "string" ? e.context.reason.slice(0, 200) : null,
        personIds: [...new Set(e.personIds)],
      };
    });
}
