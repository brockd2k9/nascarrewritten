/**
 * Driver comparison: pure calculations over published official results.
 *
 * Rules (tested in compare.test.ts):
 * - A figure belongs to one series. Figures from different series are never
 *   added together; "all series" means each series side by side.
 * - A start is an entry that took the green flag (EntryStat.isStart): a DNQ is
 *   not a start; a DQ is a start but not a DNF.
 * - Unknown is not zero: averages and laps led count only races where the
 *   figure is recorded, and say how many that is.
 * - Head-to-head counts only races both drivers started, and only where both
 *   finishing positions are known; every such race is listed for inspection.
 */

export interface CompareRow {
  raceId: string;
  raceName: string;
  raceHref: string;
  date: string | null;
  year: number;
  seriesId: string;
  trackId: string;
  trackName: string;
  teamId: string | null;
  teamName: string | null;
  manufacturerId: string | null;
  manufacturerName: string | null;
  isStart: boolean;
  isWin: boolean;
  isPole: boolean;
  isTop5: boolean;
  isTop10: boolean;
  isDnf: boolean;
  isDq: boolean;
  startPosition: number | null;
  finishPosition: number | null;
  lapsLed: number | null;
}

export interface SeasonFinish {
  year: number;
  seriesId: string;
  finalPosition: number | null;
  points: number | null;
  champion: boolean;
  /** The season is complete in the archive (a final standing, not a running one). */
  complete: boolean;
}

export interface Known {
  value: number | null;
  /** Races the figure is recorded for, out of `of`. */
  known: number;
  of: number;
}

export interface Summary {
  entries: number;
  starts: number;
  dnq: number;
  wins: number;
  poles: number;
  top5: number;
  top10: number;
  dnf: number;
  dq: number;
  winPct: number | null;
  top5Pct: number | null;
  top10Pct: number | null;
  dnfPct: number | null;
  avgStart: Known;
  avgFinish: Known;
  medianFinish: Known;
  finishStdDev: Known;
  lapsLed: Known;
  racesLed: number;
  seasons: number;
  championships: number;
  bestPointsFinish: number | null;
  top5PointsFinishes: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const pct = (n: number, d: number) => (d ? round2((n / d) * 100) : null);

export function summarize(rows: CompareRow[], seasons: SeasonFinish[]): Summary {
  const starts = rows.filter((r) => r.isStart);
  const fin = starts.map((r) => r.finishPosition).filter((x): x is number => x != null).sort((a, b) => a - b);
  const st = starts.map((r) => r.startPosition).filter((x): x is number => x != null);
  const led = starts.map((r) => r.lapsLed).filter((x): x is number => x != null);
  const mean = fin.length ? fin.reduce((a, b) => a + b, 0) / fin.length : null;
  const median = fin.length ? (fin.length % 2 ? fin[(fin.length - 1) / 2]! : (fin[fin.length / 2 - 1]! + fin[fin.length / 2]!) / 2) : null;
  const sd = mean != null && fin.length > 1 ? Math.sqrt(fin.reduce((a, b) => a + (b - mean) ** 2, 0) / (fin.length - 1)) : null;
  const complete = seasons.filter((s) => s.complete);
  const positions = complete.map((s) => s.finalPosition).filter((x): x is number => x != null);
  const n = starts.length;
  const count = (f: (r: CompareRow) => boolean) => starts.filter(f).length;
  return {
    entries: rows.length,
    starts: n,
    dnq: rows.length - n,
    wins: count((r) => r.isWin),
    poles: rows.filter((r) => r.isPole).length,
    top5: count((r) => r.isTop5),
    top10: count((r) => r.isTop10),
    dnf: count((r) => r.isDnf && !r.isDq),
    dq: count((r) => r.isDq),
    winPct: pct(count((r) => r.isWin), n),
    top5Pct: pct(count((r) => r.isTop5), n),
    top10Pct: pct(count((r) => r.isTop10), n),
    dnfPct: pct(count((r) => r.isDnf && !r.isDq), n),
    avgStart: { value: st.length ? round2(st.reduce((a, b) => a + b, 0) / st.length) : null, known: st.length, of: n },
    avgFinish: { value: mean != null ? round2(mean) : null, known: fin.length, of: n },
    medianFinish: { value: median, known: fin.length, of: n },
    finishStdDev: { value: sd != null ? round2(sd) : null, known: fin.length, of: n },
    lapsLed: { value: led.length ? led.reduce((a, b) => a + b, 0) : null, known: led.length, of: n },
    racesLed: starts.filter((r) => (r.lapsLed ?? 0) > 0).length,
    seasons: new Set(starts.map((r) => r.year)).size,
    championships: complete.filter((s) => s.champion).length,
    bestPointsFinish: positions.length ? Math.min(...positions) : null,
    top5PointsFinishes: positions.filter((p) => p <= 5).length,
  };
}

export interface Scope {
  /** Series ids in scope, premier first. */
  seriesIds: string[];
  from: number | null;
  to: number | null;
}

export const inScope = (scope: Scope) => (r: { seriesId: string; year: number }) =>
  scope.seriesIds.includes(r.seriesId) && (scope.from == null || r.year >= scope.from) && (scope.to == null || r.year <= scope.to);

/** One summary per series in scope; never a combined one. */
export function bySeries(rows: CompareRow[], seasons: SeasonFinish[], scope: Scope): Map<string, Summary> {
  const keep = inScope(scope);
  return new Map(scope.seriesIds.map((id) => [id, summarize(rows.filter((r) => r.seriesId === id && keep(r)), seasons.filter((s) => s.seriesId === id && keep(s)))]));
}

export interface HeadToHeadRace {
  raceId: string;
  raceName: string;
  raceHref: string;
  date: string | null;
  seriesId: string;
  trackName: string;
  a: number | null;
  b: number | null;
  /** Who finished ahead, or null when a finish is not recorded. */
  ahead: "A" | "B" | null;
}

export interface HeadToHead {
  /** Races both drivers started, by series. */
  races: HeadToHeadRace[];
  bySeries: Map<string, { shared: number; decided: number; aAhead: number; bAhead: number; unknown: number; aWins: number; bWins: number }>;
}

/**
 * Races both drivers started (a shared race, not a shared weekend: a Cup race
 * and a Grand National race on the same weekend are two races).
 */
export function headToHead(a: CompareRow[], b: CompareRow[], scope: Scope): HeadToHead {
  const keep = inScope(scope);
  const bRace = new Map(b.filter((r) => r.isStart && keep(r)).map((r) => [r.raceId, r]));
  const races: HeadToHeadRace[] = [];
  for (const x of a.filter((r) => r.isStart && keep(r))) {
    const y = bRace.get(x.raceId);
    if (!y) continue;
    const ahead = x.finishPosition != null && y.finishPosition != null ? (x.finishPosition < y.finishPosition ? "A" : "B") : null;
    races.push({ raceId: x.raceId, raceName: x.raceName, raceHref: x.raceHref, date: x.date, seriesId: x.seriesId, trackName: x.trackName, a: x.finishPosition, b: y.finishPosition, ahead });
  }
  races.sort((p, q) => (p.date ?? "").localeCompare(q.date ?? ""));
  const out: HeadToHead["bySeries"] = new Map();
  for (const id of scope.seriesIds) {
    const rs = races.filter((r) => r.seriesId === id);
    out.set(id, {
      shared: rs.length,
      decided: rs.filter((r) => r.ahead).length,
      aAhead: rs.filter((r) => r.ahead === "A").length,
      bAhead: rs.filter((r) => r.ahead === "B").length,
      unknown: rs.filter((r) => !r.ahead).length,
      aWins: rs.filter((r) => r.a === 1).length,
      bWins: rs.filter((r) => r.b === 1).length,
    });
  }
  return { races, bySeries: out };
}

export interface GroupLine {
  id: string;
  name: string;
  seriesId: string;
  starts: number;
  wins: number;
  top5: number;
  avgFinish: Known;
}

/** Starts, wins and average finish grouped by track, team or make, per series. */
export function groupBy(rows: CompareRow[], scope: Scope, key: (r: CompareRow) => { id: string; name: string } | null): GroupLine[] {
  const keep = inScope(scope);
  const groups = new Map<string, { id: string; name: string; seriesId: string; rows: CompareRow[] }>();
  for (const r of rows) {
    if (!r.isStart || !keep(r)) continue;
    const k = key(r);
    if (!k) continue;
    const g = groups.get(`${r.seriesId}|${k.id}`) ?? { ...k, seriesId: r.seriesId, rows: [] };
    g.rows.push(r);
    groups.set(`${r.seriesId}|${k.id}`, g);
  }
  return [...groups.values()]
    .map((g) => {
      const s = summarize(g.rows, []);
      return { id: g.id, name: g.name, seriesId: g.seriesId, starts: s.starts, wins: s.wins, top5: s.top5, avgFinish: s.avgFinish };
    })
    .sort((p, q) => q.starts - p.starts || q.wins - p.wins || p.name.localeCompare(q.name));
}

/** Which side is higher; "lower is better" fields say so. Null when either side is unknown. */
export function edge(a: number | null, b: number | null, lowerIsBetter = false): "A" | "B" | "EVEN" | null {
  if (a == null || b == null) return null;
  if (a === b) return "EVEN";
  return (a > b) !== lowerIsBetter ? "A" : "B";
}
