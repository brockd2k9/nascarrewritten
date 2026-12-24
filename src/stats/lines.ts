import type { Scope, StatLineOut, Subject } from "./types";

/**
 * Statistical lines: one per (scope, subject). Built from FactRows — the
 * per-entry facts the engine has already decided (start, win, pole...). The
 * aggregation never re-derives a definition; it only counts.
 *
 * Counts are sums of known values. Averages use only known inputs. The
 * `known` columns and `extra.unknown` report what was missing so the UI can
 * mark incomplete totals — unknown is never treated as zero.
 */

export interface FactRow {
  entryId: string;
  raceId: string;
  seasonId: string;
  year: number;
  /** Global chronological order (season year, then race sequence). */
  order: number;
  trackId: string;
  driverId: string | null;
  teamId: string | null;
  carNumber: string | null;
  manufacturerId: string | null;
  isStart: boolean;
  isDnq: boolean;
  isWin: boolean;
  isPole: boolean | null;
  isTop5: boolean;
  isTop10: boolean;
  isDnf: boolean;
  isDq: boolean;
  outcomeUnknown: boolean;
  dnfStatusUnknown: boolean;
  finishPosition: number | null;
  startPosition: number | null;
  lapsCompleted: number | null;
  lapsLed: number | null;
  prizeMoney: number | null;
  qualifyingSpeedMph: number | null;
  fastestLapSpeedMph: number | null;
  hasFastestLap: boolean;
  raceShortened: boolean;
  raceDelayed: boolean;
}

interface Acc {
  line: StatLineOut;
  sumFinish: number;
  sumStart: number;
  prize: number;
  rows: FactRow[];
}

export function lineKey(scope: Scope, subject: Subject, subjectId: string, seasonId: string | null, trackId: string | null) {
  return [scope, subject, subjectId, seasonId ?? "-", trackId ?? "-"].join("|");
}

/**
 * The key a row is stored under. A season belongs to one series, but a career
 * or a track line names none, so a series other than the premier one puts its
 * id in front: the two series' lines never share a row.
 */
export function storedKey(key: string, scope: string, series: { id: string; premier: boolean }) {
  return series.premier || scope === "SEASON" ? key : `${series.id}|${key}`;
}

function emptyLine(scope: Scope, subjectType: Subject, subjectId: string, seriesId: string, seasonId: string | null, trackId: string | null): StatLineOut {
  return {
    key: lineKey(scope, subjectType, subjectId, seasonId, trackId),
    scope,
    subjectType,
    subjectId,
    seriesId,
    seasonId,
    trackId,
    entries: 0,
    starts: 0,
    wins: 0,
    poles: 0,
    top5: 0,
    top10: 0,
    dnf: 0,
    dq: 0,
    dnq: 0,
    finishesKnown: 0,
    avgFinish: null,
    startsKnown: 0,
    avgStart: null,
    bestFinish: null,
    lapsCompleted: 0,
    lapsCompletedKnown: 0,
    lapsLed: 0,
    lapsLedKnown: 0,
    racesLed: 0,
    prizeMoney: null,
    prizeMoneyKnown: 0,
    winPct: null,
    top5Pct: null,
    top10Pct: null,
    dnfPct: null,
    points: null,
    finalPosition: null,
    behindLeader: null,
    championships: null,
    winsFromPole: 0,
    winsOutsideTop10: 0,
    fastestLaps: 0,
    shortenedWins: 0,
    delayedWins: 0,
    longestWinStreak: null,
    longestTop5Streak: null,
    longestTop10Streak: null,
    longestStartStreak: null,
    winningSeasonStreak: null,
    bestQualifyingSpeed: null,
    fastestRaceLapSpeed: null,
    extra: {
      unknown: { finish: 0, start: 0, dnfStatus: 0, outcome: 0, points: 0 },
      longestPoleStreak: null,
      firstStartRaceId: null,
      lastStartRaceId: null,
      firstWinRaceId: null,
      lastWinRaceId: null,
      seasons: 0,
    },
  };
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const pct = (n: number, d: number) => (d > 0 ? r2((n * 100) / d) : null);

function add(acc: Acc, f: FactRow) {
  const l = acc.line;
  acc.rows.push(f);
  l.entries++;
  if (f.isDnq) l.dnq++;
  if (f.outcomeUnknown) l.extra.unknown.outcome++;
  if (f.prizeMoney !== null) {
    acc.prize += f.prizeMoney;
    l.prizeMoneyKnown++;
  }
  if (!f.isStart) return;
  l.starts++;
  if (f.isWin) l.wins++;
  if (f.isPole) l.poles++;
  if (f.isTop5) l.top5++;
  if (f.isTop10) l.top10++;
  if (f.isDnf) l.dnf++;
  if (f.isDq) l.dq++;
  if (f.dnfStatusUnknown) l.extra.unknown.dnfStatus++;
  if (f.finishPosition !== null && !f.isDq) {
    l.finishesKnown++;
    acc.sumFinish += f.finishPosition;
    l.bestFinish = l.bestFinish === null ? f.finishPosition : Math.min(l.bestFinish, f.finishPosition);
  } else if (!f.isDq) l.extra.unknown.finish++;
  if (f.startPosition !== null) {
    l.startsKnown++;
    acc.sumStart += f.startPosition;
  } else l.extra.unknown.start++;
  if (f.lapsCompleted !== null) {
    l.lapsCompleted += f.lapsCompleted;
    l.lapsCompletedKnown++;
  }
  if (f.lapsLed !== null) {
    l.lapsLed += f.lapsLed;
    l.lapsLedKnown++;
    if (f.lapsLed > 0) l.racesLed++;
  }
  if (f.isWin && f.isPole) l.winsFromPole++;
  if (f.isWin && f.startPosition !== null && f.startPosition > 10) l.winsOutsideTop10++;
  if (f.hasFastestLap) l.fastestLaps++;
  if (f.isWin && f.raceShortened) l.shortenedWins++;
  if (f.isWin && f.raceDelayed) l.delayedWins++;
  if (f.qualifyingSpeedMph !== null) l.bestQualifyingSpeed = Math.max(l.bestQualifyingSpeed ?? 0, f.qualifyingSpeedMph);
  if (f.fastestLapSpeedMph !== null) l.fastestRaceLapSpeed = Math.max(l.fastestRaceLapSpeed ?? 0, f.fastestLapSpeedMph);
}

/** Longest run of consecutive `true` (null breaks a run: it cannot be credited). */
export function longestRun(values: (boolean | null)[]): number {
  let best = 0;
  let cur = 0;
  for (const v of values) {
    cur = v === true ? cur + 1 : 0;
    best = Math.max(best, cur);
  }
  return best;
}

/** Collapse a subject's rows to one result per race (a driver in two cars counts once). */
function perRace(rows: FactRow[]) {
  const m = new Map<string, { order: number; started: boolean; win: boolean; top5: boolean | null; top10: boolean | null; pole: boolean | null }>();
  for (const f of rows) {
    if (!f.isStart) continue;
    const finishKnown = f.finishPosition !== null || f.isDq;
    const cur = m.get(f.raceId) ?? { order: f.order, started: true, win: false, top5: false, top10: false, pole: false };
    cur.win ||= f.isWin;
    cur.top5 = cur.top5 === true || f.isTop5 ? true : !finishKnown ? null : cur.top5;
    cur.top10 = cur.top10 === true || f.isTop10 ? true : !finishKnown ? null : cur.top10;
    cur.pole = cur.pole === true || f.isPole === true ? true : f.isPole === null ? null : cur.pole;
    m.set(f.raceId, cur);
  }
  return [...m.values()].sort((a, b) => a.order - b.order);
}

export interface LineContext {
  seriesId: string;
  /** Chronologically ordered stat-eligible race ids per scope key, for "consecutive starts". */
  scopeRaces: (scope: Scope, seasonId: string | null, trackId: string | null) => string[];
}

export function buildLines(facts: FactRow[], ctx: LineContext): Map<string, StatLineOut> {
  const accs = new Map<string, Acc>();
  const touch = (scope: Scope, subject: Subject, id: string | null, seasonId: string | null, trackId: string | null, f: FactRow) => {
    if (!id) return;
    const key = lineKey(scope, subject, id, seasonId, trackId);
    let acc = accs.get(key);
    if (!acc) {
      acc = { line: emptyLine(scope, subject, id, ctx.seriesId, seasonId, trackId), sumFinish: 0, sumStart: 0, prize: 0, rows: [] };
      accs.set(key, acc);
    }
    add(acc, f);
  };
  const sorted = [...facts].sort((a, b) => a.order - b.order || a.entryId.localeCompare(b.entryId));
  for (const f of sorted) {
    const owner = f.teamId && f.carNumber ? `${f.teamId}#${f.carNumber}` : null;
    for (const [subject, id] of [
      ["DRIVER", f.driverId],
      ["TEAM", f.teamId],
      ["MANUFACTURER", f.manufacturerId],
    ] as const) {
      touch("CAREER", subject, id, null, null, f);
      touch("SEASON", subject, id, f.seasonId, null, f);
      touch("TRACK", subject, id, null, f.trackId, f);
    }
    touch("SEASON", "OWNER_CAR", owner, f.seasonId, null, f);
  }

  const out = new Map<string, StatLineOut>();
  for (const acc of accs.values()) {
    const l = acc.line;
    l.avgFinish = l.finishesKnown > 0 ? r2(acc.sumFinish / l.finishesKnown) : null;
    l.avgStart = l.startsKnown > 0 ? r2(acc.sumStart / l.startsKnown) : null;
    l.prizeMoney = l.prizeMoneyKnown > 0 ? r2(acc.prize) : null;
    l.winPct = pct(l.wins, l.starts);
    l.top5Pct = pct(l.top5, l.starts);
    l.top10Pct = pct(l.top10, l.starts);
    l.dnfPct = pct(l.dnf, l.starts);
    const starts = acc.rows.filter((f) => f.isStart);
    l.extra.firstStartRaceId = starts[0]?.raceId ?? null;
    l.extra.lastStartRaceId = starts.at(-1)?.raceId ?? null;
    const wins = starts.filter((f) => f.isWin);
    l.extra.firstWinRaceId = wins[0]?.raceId ?? null;
    l.extra.lastWinRaceId = wins.at(-1)?.raceId ?? null;
    l.extra.seasons = new Set(starts.map((f) => f.seasonId)).size;

    if (l.subjectType === "DRIVER") {
      const races = perRace(acc.rows);
      l.longestWinStreak = longestRun(races.map((r) => r.win));
      l.longestTop5Streak = longestRun(races.map((r) => r.top5));
      l.longestTop10Streak = longestRun(races.map((r) => r.top10));
      l.extra.longestPoleStreak = longestRun(races.map((r) => r.pole));
      const startedIds = new Set(starts.map((f) => f.raceId));
      l.longestStartStreak = longestRun(ctx.scopeRaces(l.scope, l.seasonId, l.trackId).map((id) => startedIds.has(id)));
    }
    out.set(l.key, l);
  }
  return out;
}
