import type { EventAggregateOut, RaceStatOut } from "./types";

/**
 * Event-side aggregates (weather, cautions, red flags, lead changes) for
 * ALL / SEASON / TRACK / LAYOUT. Totals add only known values; the `known`
 * columns say how many races contributed, so an incomplete total is never
 * mistaken for a complete one.
 */

export interface EventRow {
  stat: RaceStatOut;
  /** Run and published (cancelled races contribute only to `cancelled`). */
  ran: boolean;
  redFlagDurations: (number | null)[];
}

function empty(scope: EventAggregateOut["scope"], scopeId: string | null): EventAggregateOut {
  return {
    key: `${scope}|${scopeId ?? "-"}`,
    scope,
    scopeId,
    races: 0,
    delayed: 0,
    shortened: 0,
    postponed: 0,
    cancelled: 0,
    weatherKnown: 0,
    cautions: 0,
    cautionsKnown: 0,
    cautionLaps: 0,
    cautionLapsKnown: 0,
    redFlags: 0,
    redFlagsKnown: 0,
    redFlagMinutes: 0,
    redFlagMinutesKnown: 0,
    leadChanges: 0,
    leadChangesKnown: 0,
    extra: { avgLapsPerCaution: null, avgRedFlagMinutes: null, longestRedFlagMinutes: null, mostCautionsInRace: null, mostRedFlagsInRace: null },
  };
}

export function buildEventAggregates(rows: EventRow[]): EventAggregateOut[] {
  const map = new Map<string, { agg: EventAggregateOut; lapsForAvg: number; cautionsForAvg: number; flagMinutes: number; flagsTimed: number }>();
  const touch = (scope: EventAggregateOut["scope"], id: string | null, row: EventRow) => {
    const key = `${scope}|${id ?? "-"}`;
    let m = map.get(key);
    if (!m) {
      m = { agg: empty(scope, id), lapsForAvg: 0, cautionsForAvg: 0, flagMinutes: 0, flagsTimed: 0 };
      map.set(key, m);
    }
    const a = m.agg;
    const s = row.stat;
    if (s.isCancelled) {
      a.cancelled++;
      return;
    }
    if (!row.ran) return;
    a.races++;
    if (s.isDelayed !== null || s.isShortened !== null) a.weatherKnown++;
    if (s.isDelayed) a.delayed++;
    if (s.isShortened) a.shortened++;
    if (s.isPostponed) a.postponed++;
    if (s.cautions !== null) {
      a.cautions += s.cautions;
      a.cautionsKnown++;
      a.extra.mostCautionsInRace = Math.max(a.extra.mostCautionsInRace ?? 0, s.cautions);
    }
    if (s.cautionLaps !== null) {
      a.cautionLaps += s.cautionLaps;
      a.cautionLapsKnown++;
    }
    if (s.cautions !== null && s.cautionLaps !== null) {
      m.cautionsForAvg += s.cautions;
      m.lapsForAvg += s.cautionLaps;
    }
    if (s.redFlags !== null) {
      a.redFlags += s.redFlags;
      a.redFlagsKnown++;
      a.extra.mostRedFlagsInRace = Math.max(a.extra.mostRedFlagsInRace ?? 0, s.redFlags);
    }
    if (s.redFlagMinutes !== null) {
      a.redFlagMinutes += s.redFlagMinutes;
      a.redFlagMinutesKnown++;
    }
    for (const d of row.redFlagDurations) {
      if (d === null) continue;
      m.flagMinutes += d;
      m.flagsTimed++;
      a.extra.longestRedFlagMinutes = Math.max(a.extra.longestRedFlagMinutes ?? 0, d);
    }
    if (s.leadChanges !== null) {
      a.leadChanges += s.leadChanges;
      a.leadChangesKnown++;
    }
  };
  for (const row of rows) {
    touch("ALL", null, row);
    touch("SEASON", row.stat.seasonId, row);
    touch("TRACK", row.stat.trackId, row);
    if (row.stat.layoutId) touch("LAYOUT", row.stat.layoutId, row);
  }
  return [...map.values()].map(({ agg, lapsForAvg, cautionsForAvg, flagMinutes, flagsTimed }) => {
    agg.extra.avgLapsPerCaution = cautionsForAvg > 0 ? Math.round((lapsForAvg / cautionsForAvg) * 100) / 100 : null;
    agg.extra.avgRedFlagMinutes = flagsTimed > 0 ? Math.round((flagMinutes / flagsTimed) * 100) / 100 : null;
    return agg;
  });
}
