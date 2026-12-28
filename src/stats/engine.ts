import { analyzeRace, type RaceAnalysis } from "./race";
import { buildEventAggregates, type EventRow } from "./events";
import { buildLines, lineKey, longestRun, type FactRow } from "./lines";
import { computeRecords } from "./records";
import { scoreEntry, type PointsRules } from "./rules";
import { computeStandings, type StandingsEntry } from "./standings";

/**
 * Whether a completed race ran far enough to pay points (S5). true = pays
 * in full; false = stopped short, pays nothing; null = shortened but its
 * distance is not recorded, so points are unknown.
 */
export function reachedMinimumDistance(r: RaceInput, fraction: number): boolean | null {
  if (fraction <= 0) return true;
  if (r.scheduledLaps !== null && r.actualLaps !== null && r.scheduledLaps > 0) return r.actualLaps >= fraction * r.scheduledLaps;
  if (r.scheduledDistanceMiles !== null && r.actualDistanceMiles !== null && r.scheduledDistanceMiles > 0)
    return r.actualDistanceMiles >= fraction * r.scheduledDistanceMiles;
  const shortened = r.weatherOutcome === "SHORTENED" || r.weatherOutcome === "DELAYED_AND_SHORTENED";
  return shortened ? null : true;
}
import type { EngineInput, EngineOutput, EntryInput, EntryStatOut, RaceInput, SeasonInput, StandingsRowOut, StatLineOut } from "./types";

/**
 * THE statistics engine — the single source of truth for every derived
 * number on the site. Pure and deterministic: same input, same output.
 *
 *   computeAll(input) → entry stats, race stats, standings after every
 *   round, stat lines (career/season/track × driver/team/manufacturer/owner),
 *   event aggregates, and the record book.
 *
 * Bump ENGINE_VERSION whenever a definition changes; `stats:verify` reports
 * stored output from another version as stale.
 */
export const ENGINE_VERSION = "2.3.0";

export function ownerKey(teamId: string | null, carNumber: string | null) {
  return teamId && carNumber ? `${teamId}#${carNumber}` : null;
}

export function computeAll(input: EngineInput): EngineOutput {
  const seasons = new Map(input.seasons.map((s) => [s.id, s]));
  const entriesByRace = new Map<string, EntryInput[]>();
  for (const e of input.entries) {
    const arr = entriesByRace.get(e.raceId);
    if (arr) arr.push(e);
    else entriesByRace.set(e.raceId, [e]);
  }
  const races = [...input.races]
    .filter((r) => seasons.has(r.seasonId))
    .sort((a, b) => seasons.get(a.seasonId)!.year - seasons.get(b.seasonId)!.year || a.sequence - b.sequence || a.id.localeCompare(b.id));
  const order = new Map(races.map((r, i) => [r.id, i]));

  // ── 1. Race analysis (only published races contribute results)
  const analyses = new Map<string, RaceAnalysis>();
  for (const r of races) {
    const entries = r.published ? (entriesByRace.get(r.id) ?? []) : [];
    analyses.set(r.id, analyzeRace(r, entries, r.seasonId));
  }
  const ran = (r: RaceInput) => r.published && r.status === "COMPLETED";

  // ── 2. Points per entry
  const entryStats: EntryStatOut[] = [];
  const facts: FactRow[] = [];
  const driverPts = new Map<string, number | null>();
  const ownerPts = new Map<string, number | null>();
  const driverMax = new Map<string, number | null>();
  const ownerMax = new Map<string, number | null>();
  for (const r of races) {
    if (!ran(r)) continue;
    const season = seasons.get(r.seasonId)!;
    const a = analyses.get(r.id)!;
    const pointsRace = r.countsForPoints && r.round !== null;
    const driverRules = r.pointsRulesOverride ?? season.driverRules;
    const ownerRules = r.pointsRulesOverride ?? season.ownerRules ?? season.driverRules;
    const shortened = a.stat.isShortened === true;
    const delayed = a.stat.isDelayed === true;
    for (const e of a.entries) {
      const f = a.facts.get(e.id)!;
      const ctx = {
        finishPosition: e.finishPosition,
        qualifyingPosition: e.qualifyingPosition,
        lapsCompleted: e.lapsCompleted,
        lapsLed: f.lapsLed,
        ledLap: f.ledLap,
        isWin: f.isOfficialWinner,
        isPole: f.isPole,
        poleByQualifying: f.poleByQualifying,
        poleCandidate: f.poleCandidate,
        ledMostLaps: f.ledMostLaps,
        mostLedCandidate: f.mostLedCandidate,
        scheduledDistanceMiles: r.scheduledDistanceMiles,
        actualDistanceMiles: r.actualDistanceMiles,
      };
      const score = (rules: PointsRules | null) => {
        if (!pointsRace || !f.isStart || !e.pointsEligible) return { applicable: false as const, total: null, max: null, lines: [] };
        if (!rules) return { applicable: true as const, total: null, max: null, lines: [], note: "No points system assigned" };
        const reached = reachedMinimumDistance(r, rules.minimumDistanceForPoints ?? 0);
        if (reached === false)
          return { applicable: true as const, total: 0, max: 0, lines: [], note: "Stopped before the minimum distance — no points" };
        if (reached === null)
          return { applicable: true as const, total: null, max: null, lines: [], note: "Shortened race with no recorded distance — points unknown" };
        return { applicable: true as const, ...scoreEntry(rules, ctx, { disqualified: f.isDq }) };
      };
      const dp = score(driverRules);
      const op = score(ownerRules);
      driverPts.set(e.id, dp.total);
      ownerPts.set(e.id, op.total);
      driverMax.set(e.id, dp.max);
      ownerMax.set(e.id, op.max);
      entryStats.push({
        entryId: e.id,
        raceId: r.id,
        seasonId: r.seasonId,
        driverId: e.driverId,
        teamId: e.teamId,
        carNumber: e.carNumber,
        manufacturerId: e.manufacturerId,
        trackId: r.trackId,
        layoutId: r.layoutId,
        isStart: f.isStart,
        isWin: f.isWin,
        isPole: f.isPole === true,
        isTop5: f.isTop5,
        isTop10: f.isTop10,
        isDnf: f.isDnf,
        isDq: f.isDq,
        countsForStats: r.countsForStats,
        driverPoints: dp.total,
        ownerPoints: op.total,
        driverMaxPoints: dp.max,
        ownerMaxPoints: op.max,
        pointsDetail: pointsRace ? { driver: dp, owner: op } : null,
      });
      if (r.countsForStats) {
        facts.push({
          entryId: e.id,
          raceId: r.id,
          seasonId: r.seasonId,
          year: season.year,
          order: order.get(r.id)!,
          trackId: r.trackId,
          driverId: e.driverId,
          teamId: e.teamId,
          carNumber: e.carNumber,
          manufacturerId: e.manufacturerId,
          isStart: f.isStart,
          isDnq: e.outcome === "DID_NOT_QUALIFY",
          isWin: f.isWin,
          isPole: f.isPole,
          isTop5: f.isTop5,
          isTop10: f.isTop10,
          isDnf: f.isDnf,
          isDq: f.isDq,
          outcomeUnknown: e.outcome === "UNKNOWN" && !f.isStart,
          dnfStatusUnknown: f.isStart && (e.outcome === "STARTED" || e.outcome === "UNKNOWN"),
          finishPosition: f.isStart ? e.finishPosition : null,
          startPosition: f.isStart ? e.startPosition : null,
          lapsCompleted: f.isStart ? e.lapsCompleted : null,
          lapsLed: f.isStart ? f.lapsLed : null,
          prizeMoney: e.prizeMoney,
          qualifyingSpeedMph: e.qualifyingSpeedMph,
          fastestLapSpeedMph: r.fastestLap?.entryId === e.id ? r.fastestLap.speedMph : null,
          hasFastestLap: r.fastestLap?.entryId === e.id,
          raceShortened: shortened,
          raceDelayed: delayed,
        });
      }
    }
  }

  // ── 3. Standings, round by round
  const standings: StandingsRowOut[] = [];
  for (const season of input.seasons) {
    const pointsRaces = races.filter((r) => r.seasonId === season.id && ran(r) && r.countsForPoints && r.round !== null);
    const tiebreakers = season.driverRules?.tiebreakers ?? (["MOST_WINS", "BEST_FINISH_COUNTBACK"] as PointsRules["tiebreakers"]);
    const ownerTiebreakers = (season.ownerRules ?? season.driverRules)?.tiebreakers ?? tiebreakers;
    const driverFloor = season.driverRules?.zeroFloor ?? "NONE";
    const ownerFloor = (season.ownerRules ?? season.driverRules)?.zeroFloor ?? driverFloor;
    for (const championship of ["DRIVER", "OWNER"] as const) {
      const rounds = pointsRaces.map((r) => {
        const a = analyses.get(r.id)!;
        const entries: StandingsEntry[] = [];
        for (const e of a.entries) {
          const f = a.facts.get(e.id)!;
          if (!f.isStart || !e.pointsEligible) continue;
          const key = championship === "DRIVER" ? e.driverId : ownerKey(e.teamId, e.carNumber);
          if (!key) continue; // unresolved driver / car without team: reported via completeness
          entries.push({
            subjectKey: key,
            driverId: championship === "DRIVER" ? e.driverId : null,
            teamId: championship === "OWNER" ? e.teamId : null,
            carNumber: championship === "OWNER" ? e.carNumber : null,
            points: (championship === "DRIVER" ? driverPts : ownerPts).get(e.id) ?? null,
            maxPoints: (championship === "DRIVER" ? driverMax : ownerMax).get(e.id) ?? null,
            isWin: f.isWin,
            isPole: f.isPole === true,
            isTop5: f.isTop5,
            isTop10: f.isTop10,
            isDnf: f.isDnf,
            lapsLed: f.lapsLed,
            finishPosition: f.isDq ? null : e.finishPosition,
          });
        }
        return { round: r.round!, raceId: r.id, entries };
      });
      if (rounds.length === 0) continue;
      standings.push(
        ...computeStandings({
          seasonId: season.id,
          championship,
          rounds,
          adjustments: season.adjustments.filter((a) => a.championship === championship),
          tiebreakers: championship === "DRIVER" ? tiebreakers : ownerTiebreakers,
          zeroFloor: championship === "DRIVER" ? driverFloor : ownerFloor,
          subjectOf: (adj) =>
            championship === "DRIVER"
              ? adj.personId
                ? { subjectKey: adj.personId, driverId: adj.personId, teamId: null, carNumber: null }
                : null
              : ownerKey(adj.teamId, adj.carNumber)
                ? { subjectKey: ownerKey(adj.teamId, adj.carNumber)!, driverId: null, teamId: adj.teamId, carNumber: adj.carNumber }
                : null,
        }),
      );
    }
  }

  // ── 4. Stat lines
  const statRaces = races.filter((r) => ran(r) && r.countsForStats);
  const scopeRaceCache = new Map<string, string[]>();
  const lines = buildLines(facts, {
    seriesId: input.seriesId,
    scopeRaces: (scope, seasonId, trackId) => {
      const k = `${scope}|${seasonId}|${trackId}`;
      let ids = scopeRaceCache.get(k);
      if (!ids) {
        ids = statRaces.filter((r) => (scope !== "SEASON" || r.seasonId === seasonId) && (scope !== "TRACK" || r.trackId === trackId)).map((r) => r.id);
        scopeRaceCache.set(k, ids);
      }
      return ids;
    },
  });
  applyChampionships(lines, standings, seasons);
  // Only seasons with results entered can continue or break a streak.
  const seasonsWithResults = new Set(statRaces.map((r) => r.seasonId));
  applyWinningSeasonStreaks(lines, input.seasons.filter((s) => seasonsWithResults.has(s.id)));

  // ── 5. Events and records
  const eventRows: EventRow[] = races
    .filter((r) => r.countsForStats && (ran(r) || r.status === "CANCELLED"))
    .map((r) => ({ stat: analyses.get(r.id)!.stat, ran: ran(r), redFlagDurations: r.redFlagDetails.map((d) => d.durationMinutes) }));
  const eventAggregates = buildEventAggregates(eventRows);
  const statLines = [...lines.values()];
  const records = computeRecords({
    lines: statLines,
    facts,
    raceStats: statRaces.map((r) => ({
      stat: analyses.get(r.id)!.stat,
      year: seasons.get(r.seasonId)!.year,
      ran: true,
      layoutId: r.layoutId,
      marginLaps: r.marginLaps,
      marginSeconds: r.marginSeconds,
      averageSpeedMph: r.averageSpeedMph,
      fastestLap: r.fastestLap,
      redFlagDurations: r.redFlagDetails.map((d) => d.durationMinutes),
    })),
    events: eventAggregates,
  });

  return {
    entryStats,
    raceStats: races.map((r) => analyses.get(r.id)!.stat),
    standings,
    statLines,
    eventAggregates: eventAggregates.map((e) => ({ ...e, seriesId: input.seriesId })),
    records: records.map((r) => ({ ...r, seriesId: input.seriesId })),
  };
}

/** Final standings → season points/positions and career championship counts. */
function applyChampionships(
  lines: Map<string, StatLineOut>,
  standings: StandingsRowOut[],
  seasons: Map<string, SeasonInput>,
) {
  const finals = standings.filter((s) => s.isFinal);
  // A title tie surviving every tiebreaker awards no championship until the
  // administrator rules (S1).
  const leaders = new Map<string, number>();
  for (const s of finals) if (s.position === 1) leaders.set(`${s.seasonId}|${s.championship}`, (leaders.get(`${s.seasonId}|${s.championship}`) ?? 0) + 1);
  const titleUndecided = (s: StandingsRowOut) => (leaders.get(`${s.seasonId}|${s.championship}`) ?? 0) > 1;
  const titles = new Map<string, number>(); // line key → championships
  for (const s of finals) {
    const complete = (seasons.get(s.seasonId)?.complete ?? false) && !titleUndecided(s);
    const champion = s.position === 1 && complete;
    if (s.championship === "DRIVER" && s.driverId) {
      const l = lines.get(lineKey("SEASON", "DRIVER", s.driverId, s.seasonId, null));
      if (l) {
        l.points = s.points;
        l.finalPosition = s.position;
        l.behindLeader = s.behind;
        l.championships = complete ? (champion ? 1 : 0) : null;
      }
      if (champion) titles.set(lineKey("CAREER", "DRIVER", s.driverId, null, null), (titles.get(lineKey("CAREER", "DRIVER", s.driverId, null, null)) ?? 0) + 1);
    }
    if (s.championship === "OWNER" && s.teamId) {
      const l = lines.get(lineKey("SEASON", "OWNER_CAR", s.subjectKey, s.seasonId, null));
      if (l) {
        l.points = s.points;
        l.finalPosition = s.position;
        l.behindLeader = s.behind;
        l.championships = complete ? (champion ? 1 : 0) : null;
      }
      if (champion) {
        const tk = lineKey("CAREER", "TEAM", s.teamId, null, null);
        titles.set(tk, (titles.get(tk) ?? 0) + 1);
        const sk = lineKey("SEASON", "TEAM", s.teamId, s.seasonId, null);
        titles.set(sk, (titles.get(sk) ?? 0) + 1);
      }
    }
  }
  for (const l of lines.values()) {
    if (l.scope === "CAREER" && (l.subjectType === "DRIVER" || l.subjectType === "TEAM")) l.championships = titles.get(l.key) ?? 0;
    if (l.scope === "SEASON" && l.subjectType === "TEAM") {
      const complete = l.seasonId ? (seasons.get(l.seasonId)?.complete ?? false) : false;
      l.championships = complete ? (titles.get(l.key) ?? 0) : null;
    }
  }
}

/** Most consecutive seasons (in the series' season sequence) with at least one win. */
function applyWinningSeasonStreaks(lines: Map<string, StatLineOut>, seasons: SeasonInput[]) {
  const ordered = [...seasons].sort((a, b) => a.year - b.year);
  const winsBy = new Map<string, Set<string>>();
  for (const l of lines.values()) {
    if (l.scope === "SEASON" && l.subjectType === "DRIVER" && l.wins > 0) {
      const set = winsBy.get(l.subjectId) ?? new Set<string>();
      set.add(l.seasonId!);
      winsBy.set(l.subjectId, set);
    }
  }
  for (const l of lines.values()) {
    if (l.scope !== "CAREER" || l.subjectType !== "DRIVER") continue;
    const won = winsBy.get(l.subjectId);
    l.winningSeasonStreak = won ? longestRun(ordered.map((s) => won.has(s.id))) : 0;
  }
}

/**
 * Run the engine for every series and merge the rows. Keys of a non-premier
 * series are prefixed with its id, so the same driver's Cup career line and
 * Grand National career line are two different rows. The premier series
 * keeps its keys unchanged.
 */
export function computeSeries(inputs: readonly EngineInput[]): EngineOutput {
  // A single series (the archive before other series existed) passes through untouched.
  if (inputs.length === 1 && !inputs[0]!.keyPrefix) return computeAll(inputs[0]!);
  const out: EngineOutput = { entryStats: [], raceStats: [], standings: [], statLines: [], eventAggregates: [], records: [] };
  for (const input of inputs) {
    const o = computeAll(input);
    const p = input.keyPrefix ?? "";
    // Appended one by one: push(...rows) passes every row as an argument and
    // overflows the call stack once a series has a few hundred thousand rows.
    append(out.entryStats, o.entryStats);
    append(out.raceStats, o.raceStats);
    append(out.standings, o.standings);
    append(out.statLines, p ? o.statLines.map((l) => ({ ...l, key: p + l.key })) : o.statLines);
    append(out.eventAggregates, p ? o.eventAggregates.map((e) => ({ ...e, key: p + e.key })) : o.eventAggregates);
    append(out.records, o.records);
  }
  return out;
}

export function append<T>(target: T[], rows: readonly T[]) {
  for (const r of rows) target.push(r);
}
