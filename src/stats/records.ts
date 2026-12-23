import { longestRun, type FactRow } from "./lines";
import type { EventAggregateOut, RaceStatOut, RecordEntryOut, StatLineOut } from "./types";

/**
 * The record book. Every record is computed from engine output (stat lines,
 * per-entry facts, race stats) — never entered. Ranking is competition style
 * (1, 2, 2, 4) and every subject tied at the cut-off is included.
 *
 * Speed and lap-time records are kept per track CONFIGURATION (layout) and
 * never combined across configurations; races with an unknown layout are
 * left out of them. Counting records at a track span all configurations.
 */

export type RecordGroup = "Career" | "Season" | "Consecutive" | "Single race" | "Weather" | "Teams & manufacturers";
export type RecordScope = "GLOBAL" | "TRACK" | "LAYOUT";

export interface RecordDef {
  key: string;
  title: string;
  group: RecordGroup;
  scope: RecordScope;
  /** What the value counts, for column headers. */
  unit: string;
  lowerIsBetter?: boolean;
  minimum?: string;
}

export const GLOBAL_LIMIT = 25;
export const TRACK_LIMIT = 10;
export const MIN_STARTS_CAREER_RATE = 50;
export const MIN_STARTS_SEASON_RATE = 10;
export const MIN_STARTS_TRACK_RATE = 5;

const defs: RecordDef[] = [];
const def = (d: RecordDef) => (defs.push(d), d);

// Global
for (const [k, t, u] of [
  ["wins", "Most career wins", "Wins"],
  ["poles", "Most career poles", "Poles"],
  ["starts", "Most career starts", "Starts"],
  ["top5", "Most career top-5 finishes", "Top 5s"],
  ["top10", "Most career top-10 finishes", "Top 10s"],
  ["lapsLed", "Most career laps led", "Laps led"],
  ["racesLed", "Most races led", "Races led"],
  ["championships", "Most championships", "Titles"],
  ["prizeMoney", "Most career prize money", "Winnings"],
  ["fastestLaps", "Most fastest laps", "Fastest laps"],
] as const)
  def({ key: `career.${k}`, title: t, group: "Career", scope: "GLOBAL", unit: u });
def({ key: "career.winPct", title: "Highest career winning percentage", group: "Career", scope: "GLOBAL", unit: "Win %", minimum: `${MIN_STARTS_CAREER_RATE} starts` });
def({ key: "career.avgFinish", title: "Best career average finish", group: "Career", scope: "GLOBAL", unit: "Avg finish", lowerIsBetter: true, minimum: `${MIN_STARTS_CAREER_RATE} known finishes` });
for (const [k, t, u] of [
  ["wins", "Most wins in a season", "Wins"],
  ["poles", "Most poles in a season", "Poles"],
  ["top5", "Most top-5 finishes in a season", "Top 5s"],
  ["top10", "Most top-10 finishes in a season", "Top 10s"],
  ["lapsLed", "Most laps led in a season", "Laps led"],
  ["racesLed", "Most races led in a season", "Races led"],
] as const)
  def({ key: `season.${k}`, title: t, group: "Season", scope: "GLOBAL", unit: u });
def({ key: "season.avgFinish", title: "Best average finish in a season", group: "Season", scope: "GLOBAL", unit: "Avg finish", lowerIsBetter: true, minimum: `${MIN_STARTS_SEASON_RATE} known finishes` });
def({ key: "season.cautions", title: "Most cautions in a season", group: "Season", scope: "GLOBAL", unit: "Cautions", minimum: "every race's cautions known" });
def({ key: "season.redFlags", title: "Most red flags in a season", group: "Season", scope: "GLOBAL", unit: "Red flags", minimum: "every race's red flags known" });
for (const [k, t] of [
  ["wins", "Most consecutive wins"],
  ["top5", "Most consecutive top-5 finishes"],
  ["top10", "Most consecutive top-10 finishes"],
  ["poles", "Most consecutive poles"],
  ["starts", "Most consecutive starts"],
  ["winningSeasons", "Most consecutive seasons with a win"],
] as const)
  def({ key: `streak.${k}`, title: t, group: "Consecutive", scope: "GLOBAL", unit: k === "winningSeasons" ? "Seasons" : "Races" });
for (const [k, t, u] of [
  ["lapsLed", "Most laps led in a race", "Laps led"],
  ["cautions", "Most cautions in a race", "Cautions"],
  ["cautionLaps", "Most caution laps in a race", "Caution laps"],
  ["leadChanges", "Most lead changes in a race", "Lead changes"],
  ["leaders", "Most different leaders in a race", "Leaders"],
  ["redFlags", "Most red flags in a race", "Red flags"],
  ["longestRedFlag", "Longest red flag", "Minutes"],
  ["weatherDelays", "Most weather delays in a race", "Delays"],
] as const)
  def({ key: `race.${k}`, title: t, group: "Single race", scope: "GLOBAL", unit: u });
def({ key: "weather.shortenedWins", title: "Most weather-shortened victories", group: "Weather", scope: "GLOBAL", unit: "Wins" });
def({ key: "weather.delayedWins", title: "Most weather-delayed victories", group: "Weather", scope: "GLOBAL", unit: "Wins" });
def({ key: "weather.shortenedAtTrack", title: "Most weather-shortened races at a track", group: "Weather", scope: "GLOBAL", unit: "Races" });
def({ key: "weather.delayedAtTrack", title: "Most weather-delayed races at a track", group: "Weather", scope: "GLOBAL", unit: "Races" });
def({ key: "team.wins", title: "Most wins by a team", group: "Teams & manufacturers", scope: "GLOBAL", unit: "Wins" });
def({ key: "team.poles", title: "Most poles by a team", group: "Teams & manufacturers", scope: "GLOBAL", unit: "Poles" });
def({ key: "team.championships", title: "Most owners' championships by a team", group: "Teams & manufacturers", scope: "GLOBAL", unit: "Titles" });
def({ key: "manufacturer.wins", title: "Most wins by a manufacturer", group: "Teams & manufacturers", scope: "GLOBAL", unit: "Wins" });
def({ key: "manufacturer.seasonWins", title: "Most wins by a manufacturer in a season", group: "Teams & manufacturers", scope: "GLOBAL", unit: "Wins" });

// Track (all configurations)
for (const [k, t, u] of [
  ["wins", "Most wins", "Wins"],
  ["poles", "Most poles", "Poles"],
  ["starts", "Most starts", "Starts"],
  ["top5", "Most top-5 finishes", "Top 5s"],
  ["top10", "Most top-10 finishes", "Top 10s"],
  ["lapsLed", "Most laps led", "Laps led"],
] as const)
  def({ key: `track.career.${k}`, title: t, group: "Career", scope: "TRACK", unit: u });
def({ key: "track.career.avgFinish", title: "Best average finish", group: "Career", scope: "TRACK", unit: "Avg finish", lowerIsBetter: true, minimum: `${MIN_STARTS_TRACK_RATE} known finishes` });
for (const [k, t] of [
  ["wins", "Most consecutive wins"],
  ["top5", "Most consecutive top-5 finishes"],
  ["top10", "Most consecutive top-10 finishes"],
  ["poles", "Most consecutive poles"],
] as const)
  def({ key: `track.streak.${k}`, title: t, group: "Consecutive", scope: "TRACK", unit: "Races" });
for (const [k, t, u] of [
  ["lapsLed", "Most laps led in a race", "Laps led"],
  ["largestMargin", "Largest margin of victory", "Margin"],
  ["closestFinish", "Closest finish", "Seconds"],
  ["leadChanges", "Most lead changes in a race", "Lead changes"],
  ["leaders", "Most leaders in a race", "Leaders"],
  ["cautions", "Most cautions in a race", "Cautions"],
  ["cautionLaps", "Most caution laps in a race", "Caution laps"],
  ["longestRedFlag", "Longest red flag", "Minutes"],
  ["weatherDelays", "Most weather delays in a race", "Delays"],
] as const)
  def({ key: `track.race.${k}`, title: t, group: "Single race", scope: "TRACK", unit: u, lowerIsBetter: k === "closestFinish" });
for (const [k, t, u] of [
  ["wins", "Most wins in a season", "Wins"],
  ["poles", "Most poles in a season", "Poles"],
  ["top5", "Most top-5 finishes in a season", "Top 5s"],
  ["top10", "Most top-10 finishes in a season", "Top 10s"],
  ["lapsLed", "Most laps led in a season", "Laps led"],
  ["cautions", "Most cautions in a season", "Cautions"],
  ["cautionLaps", "Most caution laps in a season", "Caution laps"],
] as const)
  def({ key: `track.season.${k}`, title: t, group: "Season", scope: "TRACK", unit: u });
for (const [k, t, u] of [
  ["team.wins", "Most wins by a team", "Wins"],
  ["team.poles", "Most poles by a team", "Poles"],
  ["team.lapsLed", "Most laps led by a team", "Laps led"],
  ["manufacturer.wins", "Most wins by a manufacturer", "Wins"],
  ["manufacturer.poles", "Most poles by a manufacturer", "Poles"],
  ["manufacturer.lapsLed", "Most laps led by a manufacturer", "Laps led"],
] as const)
  def({ key: `track.${k}`, title: t, group: "Teams & manufacturers", scope: "TRACK", unit: u });

// Layout (one configuration only)
def({ key: "layout.fastestQualifying", title: "Fastest qualifying speed", group: "Single race", scope: "LAYOUT", unit: "mph" });
def({ key: "layout.fastestRaceLap", title: "Fastest race lap (speed)", group: "Single race", scope: "LAYOUT", unit: "mph" });
def({ key: "layout.fastestRaceLapTime", title: "Fastest race lap (time)", group: "Single race", scope: "LAYOUT", unit: "Seconds", lowerIsBetter: true });
def({ key: "layout.fastestRace", title: "Fastest race (average speed)", group: "Single race", scope: "LAYOUT", unit: "mph" });

export const RECORD_DEFS: readonly RecordDef[] = defs;
export const RECORD_BY_KEY: ReadonlyMap<string, RecordDef> = new Map(defs.map((d) => [d.key, d]));

export const decadeOf = (year: number) => `${Math.floor(year / 10) * 10}s`;

interface Candidate {
  value: number;
  display?: string;
  subjectType: string;
  subjectId: string;
  seasonId?: string | null;
  raceId?: string | null;
  detail?: Record<string, unknown> | null;
}

/**
 * Order of two ids. Ids are lowercase letters and digits, which sort the same
 * by code unit as by locale, and far faster (records rank tens of thousands of
 * candidates on every rebuild); anything else falls back to localeCompare.
 */
const PLAIN_ID = /^[a-z0-9]*$/;
export function compareIds(a: string, b: string): number {
  if (a === b) return 0;
  if (PLAIN_ID.test(a) && PLAIN_ID.test(b)) return a < b ? -1 : 1;
  return a.localeCompare(b);
}

/** Competition ranking; includes everyone tied at the cut-off. */
export function rankCandidates(cands: Candidate[], lowerIsBetter: boolean, limit: number) {
  const sorted = [...cands].sort((a, b) => (lowerIsBetter ? a.value - b.value : b.value - a.value) || compareIds(a.subjectId, b.subjectId) || compareIds(a.raceId ?? "", b.raceId ?? ""));
  const out: (Candidate & { rank: number })[] = [];
  sorted.forEach((c, i) => {
    const prev = out[i - 1];
    const rank = prev && prev.value === c.value ? prev.rank : i + 1;
    if (rank <= limit) out.push({ ...c, rank });
  });
  return out;
}

const fmtNum = (v: number, digits = 0) => v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export interface RecordInputs {
  lines: StatLineOut[];
  facts: FactRow[];
  raceStats: { stat: RaceStatOut; year: number; ran: boolean; layoutId: string | null; marginLaps: number | null; marginSeconds: number | null; averageSpeedMph: number | null; fastestLap: { entryId: string | null; timeSec: number | null; speedMph: number | null } | null; redFlagDurations: (number | null)[] }[];
  events: EventAggregateOut[];
}

export function computeRecords(inp: RecordInputs): RecordEntryOut[] {
  const out: RecordEntryOut[] = [];
  const push = (key: string, cands: Candidate[], opts: { trackId?: string | null; layoutId?: string | null; period?: string; limit?: number; digits?: number; fmt?: (c: Candidate) => string } = {}) => {
    const d = RECORD_BY_KEY.get(key);
    if (!d) throw new Error(`Unknown record ${key}`);
    const valid = cands.filter((c) => Number.isFinite(c.value) && (d.lowerIsBetter ? true : c.value > 0));
    for (const c of rankCandidates(valid, !!d.lowerIsBetter, opts.limit ?? (d.scope === "GLOBAL" ? GLOBAL_LIMIT : TRACK_LIMIT))) {
      out.push({
        recordKey: key,
        period: opts.period ?? "ALL",
        trackId: opts.trackId ?? null,
        layoutId: opts.layoutId ?? null,
        rank: c.rank,
        value: c.value,
        display: c.display ?? opts.fmt?.(c) ?? fmtNum(c.value, opts.digits ?? 0),
        subjectType: c.subjectType,
        subjectId: c.subjectId,
        seasonId: c.seasonId ?? null,
        raceId: c.raceId ?? null,
        detail: c.detail ?? null,
      });
    }
  };

  const driverCareer = inp.lines.filter((l) => l.scope === "CAREER" && l.subjectType === "DRIVER");
  const driverSeason = inp.lines.filter((l) => l.scope === "SEASON" && l.subjectType === "DRIVER");
  const fromLines = (lines: StatLineOut[], f: (l: StatLineOut) => number | null): Candidate[] =>
    lines.flatMap((l) => {
      const v = f(l);
      return v === null ? [] : [{ value: v, subjectType: l.subjectType, subjectId: l.subjectId, seasonId: l.seasonId }];
    });

  // ── Career
  for (const k of ["wins", "poles", "starts", "top5", "top10", "lapsLed", "racesLed", "fastestLaps"] as const) push(`career.${k}`, fromLines(driverCareer, (l) => l[k]));
  push("career.championships", fromLines(driverCareer, (l) => l.championships));
  push("career.prizeMoney", fromLines(driverCareer, (l) => l.prizeMoney), { fmt: (c) => `$${fmtNum(c.value, 0)}` });
  push("career.winPct", fromLines(driverCareer.filter((l) => l.starts >= MIN_STARTS_CAREER_RATE), (l) => l.winPct), { digits: 2, fmt: (c) => `${fmtNum(c.value, 2)}%` });
  push("career.avgFinish", fromLines(driverCareer.filter((l) => l.finishesKnown >= MIN_STARTS_CAREER_RATE), (l) => l.avgFinish), { digits: 2 });
  // ── Season
  for (const k of ["wins", "poles", "top5", "top10", "lapsLed", "racesLed"] as const) push(`season.${k}`, fromLines(driverSeason, (l) => l[k]));
  push("season.avgFinish", fromLines(driverSeason.filter((l) => l.finishesKnown >= MIN_STARTS_SEASON_RATE), (l) => l.avgFinish), { digits: 2 });
  const seasonEvents = inp.events.filter((e) => e.scope === "SEASON");
  push("season.cautions", seasonEvents.filter((e) => e.races > 0 && e.cautionsKnown === e.races).map((e) => ({ value: e.cautions, subjectType: "SEASON", subjectId: e.scopeId!, seasonId: e.scopeId })));
  push("season.redFlags", seasonEvents.filter((e) => e.races > 0 && e.redFlagsKnown === e.races).map((e) => ({ value: e.redFlags, subjectType: "SEASON", subjectId: e.scopeId!, seasonId: e.scopeId })));
  // ── Consecutive
  push("streak.wins", fromLines(driverCareer, (l) => l.longestWinStreak));
  push("streak.top5", fromLines(driverCareer, (l) => l.longestTop5Streak));
  push("streak.top10", fromLines(driverCareer, (l) => l.longestTop10Streak));
  push("streak.poles", fromLines(driverCareer, (l) => l.extra.longestPoleStreak));
  push("streak.starts", fromLines(driverCareer, (l) => l.longestStartStreak));
  push("streak.winningSeasons", fromLines(driverCareer, (l) => l.winningSeasonStreak));
  // ── Weather
  push("weather.shortenedWins", fromLines(driverCareer, (l) => l.shortenedWins));
  push("weather.delayedWins", fromLines(driverCareer, (l) => l.delayedWins));
  const trackEvents = inp.events.filter((e) => e.scope === "TRACK");
  push("weather.shortenedAtTrack", trackEvents.map((e) => ({ value: e.shortened, subjectType: "TRACK", subjectId: e.scopeId! })));
  push("weather.delayedAtTrack", trackEvents.map((e) => ({ value: e.delayed, subjectType: "TRACK", subjectId: e.scopeId! })));
  // ── Teams & manufacturers
  const teamCareer = inp.lines.filter((l) => l.scope === "CAREER" && l.subjectType === "TEAM");
  push("team.wins", fromLines(teamCareer, (l) => l.wins));
  push("team.poles", fromLines(teamCareer, (l) => l.poles));
  push("team.championships", fromLines(teamCareer, (l) => l.championships));
  push("manufacturer.wins", fromLines(inp.lines.filter((l) => l.scope === "CAREER" && l.subjectType === "MANUFACTURER"), (l) => l.wins));
  push("manufacturer.seasonWins", fromLines(inp.lines.filter((l) => l.scope === "SEASON" && l.subjectType === "MANUFACTURER"), (l) => l.wins));

  // ── Single race (global and per track/period)
  const ran = inp.raceStats.filter((r) => r.ran);
  const raceCands = (rows: typeof ran, f: (r: (typeof ran)[number]) => number | null): Candidate[] =>
    rows.flatMap((r) => {
      const v = f(r);
      return v === null ? [] : [{ value: v, subjectType: "RACE", subjectId: r.stat.raceId, raceId: r.stat.raceId, seasonId: r.stat.seasonId }];
    });
  const longestFlag = (r: (typeof ran)[number]) => {
    const known = r.redFlagDurations.filter((d): d is number => d !== null);
    return known.length ? Math.max(...known) : null;
  };
  const ledCands = (facts: FactRow[]): Candidate[] =>
    facts.filter((f) => f.isStart && f.driverId && (f.lapsLed ?? 0) > 0).map((f) => ({ value: f.lapsLed!, subjectType: "DRIVER", subjectId: f.driverId!, raceId: f.raceId, seasonId: f.seasonId }));
  const singleRace = (rows: typeof ran, facts: FactRow[], prefix: "race" | "track.race", o: { trackId?: string; period?: string }) => {
    push(`${prefix}.lapsLed`, ledCands(facts), o);
    push(`${prefix}.cautions`, raceCands(rows, (r) => r.stat.cautions), o);
    push(`${prefix}.cautionLaps`, raceCands(rows, (r) => r.stat.cautionLaps), o);
    push(`${prefix}.leadChanges`, raceCands(rows, (r) => r.stat.leadChanges), o);
    push(`${prefix}.leaders`, raceCands(rows, (r) => r.stat.leaders), o);
    push(`${prefix}.longestRedFlag`, raceCands(rows, longestFlag), o);
    push(`${prefix}.weatherDelays`, raceCands(rows, (r) => r.stat.weatherDelays), o);
  };
  singleRace(ran, inp.facts, "race", {});
  push("race.redFlags", raceCands(ran, (r) => r.stat.redFlags));

  // ── Track and layout records, for all time and each decade
  const decadesOf = (years: number[]) => ["ALL", ...new Set(years.map(decadeOf))];
  const tracks = new Set(ran.map((r) => r.stat.trackId));
  // Grouped once (in their original order) rather than scanned again for every track and decade.
  const racesByTrack = group(ran, (r) => r.stat.trackId);
  const factsByTrack = group(inp.facts, (f) => f.trackId);
  for (const trackId of tracks) {
    const trackRaces = racesByTrack.get(trackId) ?? [];
    for (const period of decadesOf(trackRaces.map((r) => r.year))) {
      const inPeriod = (year: number) => period === "ALL" || decadeOf(year) === period;
      const rows = trackRaces.filter((r) => inPeriod(r.year));
      const facts = (factsByTrack.get(trackId) ?? []).filter((f) => inPeriod(f.year));
      const o = { trackId, period };
      singleRace(rows, facts, "track.race", o);
      push(
        "track.race.largestMargin",
        raceCands(rows, (r) => (r.marginLaps === null && r.marginSeconds === null ? null : (r.marginLaps ?? 0) * 10000 + (r.marginSeconds ?? 0))),
        { ...o, fmt: (c) => fmtMargin(Math.floor(c.value / 10000), c.value % 10000) },
      );
      push("track.race.closestFinish", raceCands(rows, (r) => ((r.marginLaps ?? 0) === 0 && r.marginSeconds !== null ? r.marginSeconds : null)), { ...o, digits: 3 });

      const starts = facts.filter((f) => f.isStart);
      // Career at the track (drivers)
      const byDriver = group(starts.filter((f) => f.driverId), (f) => f.driverId!);
      const careerCands = (fn: (fs: FactRow[]) => number | null) =>
        [...byDriver].flatMap(([id, fs]) => {
          const v = fn(fs);
          return v === null ? [] : [{ value: v, subjectType: "DRIVER", subjectId: id }];
        });
      push("track.career.wins", careerCands((fs) => count(fs, (f) => f.isWin)), o);
      push("track.career.poles", careerCands((fs) => count(fs, (f) => f.isPole === true)), o);
      push("track.career.starts", careerCands((fs) => new Set(fs.map((f) => f.raceId)).size), o);
      push("track.career.top5", careerCands((fs) => count(fs, (f) => f.isTop5)), o);
      push("track.career.top10", careerCands((fs) => count(fs, (f) => f.isTop10)), o);
      push("track.career.lapsLed", careerCands((fs) => fs.reduce((s, f) => s + (f.lapsLed ?? 0), 0)), o);
      push(
        "track.career.avgFinish",
        careerCands((fs) => {
          const known = fs.filter((f) => f.finishPosition !== null && !f.isDq);
          return known.length >= MIN_STARTS_TRACK_RATE ? Math.round((known.reduce((s, f) => s + f.finishPosition!, 0) / known.length) * 100) / 100 : null;
        }),
        { ...o, digits: 2 },
      );
      const streak = (fs: FactRow[], pick: (f: FactRow) => boolean | null) => {
        const perRace = group(fs, (f) => f.raceId);
        const ordered = [...perRace.values()].sort((a, b) => a[0]!.order - b[0]!.order);
        return longestRun(ordered.map((rs) => (rs.some((f) => pick(f) === true) ? true : rs.some((f) => pick(f) === null) ? null : false)));
      };
      push("track.streak.wins", careerCands((fs) => streak(fs, (f) => f.isWin)), o);
      push("track.streak.top5", careerCands((fs) => streak(fs, (f) => (f.finishPosition === null && !f.isDq ? null : f.isTop5))), o);
      push("track.streak.top10", careerCands((fs) => streak(fs, (f) => (f.finishPosition === null && !f.isDq ? null : f.isTop10))), o);
      push("track.streak.poles", careerCands((fs) => streak(fs, (f) => f.isPole)), o);
      // Single season at the track
      const byDriverSeason = group(starts.filter((f) => f.driverId), (f) => `${f.driverId}|${f.seasonId}`);
      const seasonCands = (fn: (fs: FactRow[]) => number) =>
        [...byDriverSeason].map(([k, fs]) => ({ value: fn(fs), subjectType: "DRIVER", subjectId: k.split("|")[0]!, seasonId: fs[0]!.seasonId }));
      push("track.season.wins", seasonCands((fs) => count(fs, (f) => f.isWin)), o);
      push("track.season.poles", seasonCands((fs) => count(fs, (f) => f.isPole === true)), o);
      push("track.season.top5", seasonCands((fs) => count(fs, (f) => f.isTop5)), o);
      push("track.season.top10", seasonCands((fs) => count(fs, (f) => f.isTop10)), o);
      push("track.season.lapsLed", seasonCands((fs) => fs.reduce((s, f) => s + (f.lapsLed ?? 0), 0)), o);
      const bySeason = group(rows, (r) => r.stat.seasonId);
      const seasonSum = (fn: (r: (typeof ran)[number]) => number | null) =>
        [...bySeason].flatMap(([sid, rs]) => {
          const vals = rs.map(fn);
          return vals.some((v) => v === null) ? [] : [{ value: vals.reduce<number>((s, v) => s + (v ?? 0), 0), subjectType: "SEASON", subjectId: sid, seasonId: sid }];
        });
      push("track.season.cautions", seasonSum((r) => r.stat.cautions), o);
      push("track.season.cautionLaps", seasonSum((r) => r.stat.cautionLaps), o);
      // Teams and manufacturers at the track
      for (const [subject, pick] of [
        ["team", (f: FactRow) => f.teamId],
        ["manufacturer", (f: FactRow) => f.manufacturerId],
      ] as const) {
        const by = group(starts.filter((f) => pick(f)), (f) => pick(f)!);
        const type = subject === "team" ? "TEAM" : "MANUFACTURER";
        const cands = (fn: (fs: FactRow[]) => number) => [...by].map(([id, fs]) => ({ value: fn(fs), subjectType: type, subjectId: id }));
        push(`track.${subject}.wins`, cands((fs) => count(fs, (f) => f.isWin)), o);
        push(`track.${subject}.poles`, cands((fs) => count(fs, (f) => f.isPole === true)), o);
        push(`track.${subject}.lapsLed`, cands((fs) => fs.reduce((s, f) => s + (f.lapsLed ?? 0), 0)), o);
      }
    }
  }

  // ── Layout (configuration) speed and time records
  const layouts = new Set(ran.map((r) => r.layoutId).filter((x): x is string => !!x));
  const factById = new Map(inp.facts.map((f) => [f.entryId, f]));
  const racesByLayout = group(ran.filter((r) => r.layoutId), (r) => r.layoutId!);
  const layoutOfRace = new Map(ran.filter((r) => r.layoutId).map((r) => [r.stat.raceId, r.layoutId!]));
  const factsByLayout = group(inp.facts.filter((f) => layoutOfRace.has(f.raceId)), (f) => layoutOfRace.get(f.raceId)!);
  for (const layoutId of layouts) {
    const lr = racesByLayout.get(layoutId) ?? [];
    const trackId = lr[0]!.stat.trackId;
    const raceIds = new Set(lr.map((r) => r.stat.raceId));
    for (const period of decadesOf(lr.map((r) => r.year))) {
      const inPeriod = (year: number) => period === "ALL" || decadeOf(year) === period;
      const rows = lr.filter((r) => inPeriod(r.year));
      const o = { trackId, layoutId, period, digits: 3 };
      push(
        "layout.fastestQualifying",
        (factsByLayout.get(layoutId) ?? [])
          .filter((f) => raceIds.has(f.raceId) && inPeriod(f.year) && f.qualifyingSpeedMph !== null && f.driverId)
          .map((f) => ({ value: f.qualifyingSpeedMph!, subjectType: "DRIVER", subjectId: f.driverId!, raceId: f.raceId, seasonId: f.seasonId })),
        o,
      );
      const flDriver = (r: (typeof ran)[number]) => {
        const f = r.fastestLap?.entryId ? factById.get(r.fastestLap.entryId) : undefined;
        return f?.driverId ? { subjectType: "DRIVER", subjectId: f.driverId } : { subjectType: "RACE", subjectId: r.stat.raceId };
      };
      push(
        "layout.fastestRaceLap",
        rows.filter((r) => r.fastestLap?.speedMph != null).map((r) => ({ value: r.fastestLap!.speedMph!, ...flDriver(r), raceId: r.stat.raceId, seasonId: r.stat.seasonId })),
        o,
      );
      push(
        "layout.fastestRaceLapTime",
        rows.filter((r) => r.fastestLap?.timeSec != null).map((r) => ({ value: r.fastestLap!.timeSec!, ...flDriver(r), raceId: r.stat.raceId, seasonId: r.stat.seasonId })),
        o,
      );
      push(
        "layout.fastestRace",
        rows.filter((r) => r.averageSpeedMph !== null).map((r) => ({ value: r.averageSpeedMph!, subjectType: "RACE", subjectId: r.stat.raceId, raceId: r.stat.raceId, seasonId: r.stat.seasonId })),
        o,
      );
    }
  }
  return out;
}

export function fmtMargin(laps: number, seconds: number) {
  if (laps > 0) return `${laps} lap${laps === 1 ? "" : "s"}`;
  return `${seconds.toFixed(3).replace(/\.?0+$/, "")} sec`;
}

function group<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const i of items) {
    const k = key(i);
    const arr = m.get(k);
    if (arr) arr.push(i);
    else m.set(k, [i]);
  }
  return m;
}
const count = <T,>(items: T[], pred: (t: T) => boolean) => items.reduce((n, i) => n + (pred(i) ? 1 : 0), 0);
