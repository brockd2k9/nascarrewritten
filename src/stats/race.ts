import type { DataCategory, DataStatus, EntryInput, Issue, Outcome, RaceInput, RaceStatOut } from "./types";
import { DATA_CATEGORIES } from "./types";

/**
 * Race-level analysis: who started, won, won the pole, led the most laps;
 * race totals (cautions, red flags, weather, leaders); completeness; and the
 * validation issues that block publishing. Pure.
 *
 * Definitions (see docs/ARCHITECTURE.md §6):
 * - A start is an entry that took the green flag: FINISHED, DNF, STARTED,
 *   DISQUALIFIED — or an UNKNOWN outcome with a recorded start/finish position.
 * - DNQ, WITHDRAWN and DID_NOT_START are never starts.
 * - A win is an official 1st-place classified finish (never a DQ) in a race
 *   that counts for wins.
 * - A DNF is a starter whose outcome is DNF. DISQUALIFIED is not a DNF; a
 *   disqualified starter counts as a start and a DQ only (no win/top 5/top 10).
 * - Weather delays never change positions or outcomes.
 */

const STARTED: ReadonlySet<Outcome> = new Set(["FINISHED", "DNF", "STARTED", "DISQUALIFIED"]);
const NON_STARTERS: ReadonlySet<Outcome> = new Set(["DID_NOT_QUALIFY", "WITHDRAWN", "DID_NOT_START"]);

export function isStart(e: EntryInput): boolean {
  if (STARTED.has(e.outcome)) return true;
  if (NON_STARTERS.has(e.outcome)) return false;
  return e.startPosition !== null || e.finishPosition !== null;
}

export interface EntryFacts {
  isStart: boolean;
  isWin: boolean;
  isOfficialWinner: boolean;
  /** null = unknown */
  isPole: boolean | null;
  isTop5: boolean;
  isTop10: boolean;
  isDnf: boolean;
  isDq: boolean;
  /** Laps led, with nulls resolved to 0 when the race's laps-led data is complete. */
  lapsLed: number | null;
  /** Led at least one lap: true / false, or null when not documented (never read as false). */
  ledLap: boolean | null;
  /** Established most-laps leader; null = cannot be established from the records. */
  ledMostLaps: boolean | null;
  /** While ledMostLaps is null: could this car have led the most laps? (possible-points only) */
  mostLedCandidate: boolean;
  /** Pole recorded and decided by qualifying (only such a pole earns a bonus; S4). */
  poleByQualifying: boolean;
  /** While the pole is not recorded: is this the car that qualified 1st? (possible-points only) */
  poleCandidate: boolean;
}

export interface RaceAnalysis {
  race: RaceInput;
  entries: EntryInput[];
  facts: Map<string, EntryFacts>;
  stat: RaceStatOut;
  /** Is the pole known for this race (someone has it, or none was awarded)? */
  poleKnown: boolean;
}

const zeroWhenNoneStatuses: ReadonlySet<DataStatus> = new Set(["VERIFIED", "PROVISIONAL"]);

export function analyzeRace(race: RaceInput, entries: EntryInput[], seasonId: string): RaceAnalysis {
  const issues: Issue[] = [];
  const starters = entries.filter(isStart);
  const raceLaps = race.actualLaps ?? race.scheduledLaps;

  // ── Laps led: resolve unknowns to 0 when the known total accounts for every lap.
  const knownLed = starters.reduce((s, e) => s + (e.lapsLed ?? 0), 0);
  const ledComplete = race.actualLaps !== null && knownLed === race.actualLaps;
  // Documented non-leaders: lap counts add up, or the race records every leader
  // and this car is not one of them. Missing data is never read as zero.
  const documentedNonLeader = (e: EntryInput) => e.ledLap === false || (race.lapLeadersComplete && e.ledLap !== true);
  const effLed = (e: EntryInput): number | null =>
    e.lapsLed !== null ? e.lapsLed : ledComplete || documentedNonLeader(e) ? 0 : null;
  const unknownLedEntries = starters.filter((e) => effLed(e) === null);
  const maxKnownLed = Math.max(0, ...starters.map((e) => e.lapsLed ?? 0));
  // Could someone with unknown laps led have led as many as the known leader?
  const unknownCeiling =
    unknownLedEntries.length === 0 || ledComplete ? 0 : race.actualLaps !== null ? race.actualLaps - knownLed : Infinity;
  const documentedMost = race.mostLapsLedEntryId ? starters.find((e) => e.id === race.mostLapsLedEntryId) ?? null : null;
  if (race.mostLapsLedEntryId && !documentedMost)
    issues.push({ level: "error", code: "MOST_LED_NOT_IN_RACE", message: "The recorded most-laps leader is not a starter in this race." });
  if (documentedMost && documentedMost.lapsLed !== null && documentedMost.lapsLed < maxKnownLed)
    issues.push({ level: "error", code: "MOST_LED_CONFLICT", message: "The recorded most-laps leader has fewer laps led than another car." });
  const mostLedKnown = !!documentedMost || (maxKnownLed > 0 && maxKnownLed > unknownCeiling);
  const isMostLed = (e: EntryInput) => (documentedMost ? documentedMost.id === e.id : (e.lapsLed ?? 0) === maxKnownLed);
  if (!mostLedKnown && starters.length > 0 && !(ledComplete && maxKnownLed === 0))
    issues.push({ level: "warning", code: "MOST_LED_UNKNOWN", message: "The most-laps leader cannot be established; nobody receives that bonus (possible points shown)." });

  // ── Pole
  let poleId: string | null = null;
  let poleKnown = false;
  if (race.poleNotAwarded) {
    poleKnown = true;
  } else if (race.poleEntryId) {
    if (entries.some((e) => e.id === race.poleEntryId)) {
      poleId = race.poleEntryId;
      poleKnown = true;
    } else {
      issues.push({ level: "error", code: "POLE_NOT_IN_RACE", message: "The selected pole winner is not an entry in this race." });
    }
  } else if (starters.length > 0) {
    // The pole is never inferred from qualifying (S4): it stays unrecorded.
    issues.push({ level: "warning", code: "POLE_NOT_RECORDED", message: "The official pole winner is not recorded; nobody receives the pole bonus." });
  }
  const q1 = entries.filter((e) => e.qualifyingPosition === 1);
  const poleCandidateId = !poleKnown && q1.length === 1 ? q1[0]!.id : null;

  // ── Winner
  const winners = starters.filter((e) => e.finishPosition === 1 && e.outcome !== "DISQUALIFIED");
  const winner = winners.length === 1 ? winners[0]! : null;

  const facts = new Map<string, EntryFacts>();
  for (const e of entries) {
    const start = isStart(e);
    const led = start ? effLed(e) : 0;
    // A disqualified car keeps its start but earns no finish-based credit.
    const fp = start && e.outcome !== "DISQUALIFIED" ? e.finishPosition : null;
    facts.set(e.id, {
      isStart: start,
      isOfficialWinner: winner?.id === e.id,
      isWin: winner?.id === e.id && race.countsForWins,
      isPole: poleKnown ? poleId === e.id : null,
      isTop5: fp !== null && fp <= 5,
      isTop10: fp !== null && fp <= 10,
      isDnf: start && e.outcome === "DNF",
      isDq: e.outcome === "DISQUALIFIED",
      lapsLed: led,
      ledLap: !start ? false : led !== null ? led > 0 : e.ledLap === true ? true : null,
      ledMostLaps: !start ? false : mostLedKnown ? isMostLed(e) : ledComplete && maxKnownLed === 0 ? false : null,
      mostLedCandidate:
        start && !mostLedKnown && !(ledComplete && maxKnownLed === 0) && led !== 0 && (led === null ? e.ledLap !== false : led >= maxKnownLed),
      poleByQualifying: poleKnown && poleId === e.id && race.poleMethod === "QUALIFYING",
      poleCandidate: start && poleCandidateId === e.id,
    });
  }

  // ── Validation
  const dupes = <T,>(vals: (T | null)[]) => {
    const seen = new Set<T>();
    const d = new Set<T>();
    for (const v of vals) if (v !== null) (seen.has(v) ? d : seen).add(v);
    return [...d];
  };
  for (const p of dupes(starters.map((e) => e.finishPosition)))
    issues.push({ level: "error", code: "DUP_FINISH", message: `Finish position ${p} is used more than once.` });
  for (const p of dupes(starters.map((e) => e.startPosition)))
    issues.push({ level: "error", code: "DUP_START", message: `Start position ${p} is used more than once.` });
  for (const p of dupes(entries.map((e) => e.qualifyingPosition)))
    issues.push({ level: "error", code: "DUP_QUAL", message: `Qualifying position ${p} is used more than once.` });
  for (const d of dupes(entries.map((e) => e.driverId)))
    issues.push({ level: "warning", code: "DUP_DRIVER", message: `A driver appears on more than one entry (${d}).` });
  for (const c of dupes(starters.map((e) => e.carNumber)))
    issues.push({ level: "warning", code: "DUP_CAR", message: `Car number ${c} appears on more than one starter.` });
  for (const e of entries) {
    if (!isStart(e) && e.finishPosition !== null)
      issues.push({ level: "error", code: "NONSTARTER_FINISH", message: "A non-starter has a finish position.", entryId: e.id });
  }
  const finishes = starters.map((e) => e.finishPosition).filter((p): p is number => p !== null);
  if (finishes.some((p) => p > starters.length))
    issues.push({ level: "error", code: "FINISH_BEYOND_FIELD", message: `A finish position is larger than the number of starters (${starters.length}).` });
  if (finishes.length === starters.length && starters.length > 0) {
    const sorted = [...finishes].sort((a, b) => a - b);
    if (sorted.some((p, i) => p !== i + 1))
      issues.push({ level: "error", code: "FINISH_GAPS", message: "Finish positions must run 1, 2, 3… without gaps." });
  }
  if (starters.length > 0 && !starters.some((e) => e.finishPosition === 1))
    issues.push({ level: "error", code: "NO_WINNER", message: "No starter is recorded in 1st place." });
  if (winners.length === 0 && starters.some((e) => e.finishPosition === 1 && e.outcome === "DISQUALIFIED"))
    issues.push({ level: "warning", code: "WINNER_DQ", message: "The 1st-place car is disqualified; the race has no official winner." });
  if (raceLaps !== null) {
    if (knownLed > raceLaps)
      issues.push({ level: "error", code: "LAPS_LED_EXCEED", message: `Laps led add up to ${knownLed}, more than the ${raceLaps} race laps.` });
    for (const e of starters)
      if (e.lapsCompleted !== null && e.lapsCompleted > raceLaps)
        issues.push({ level: "error", code: "LAPS_EXCEED", message: `An entry completed ${e.lapsCompleted} laps; the race had ${raceLaps}.`, entryId: e.id });
  }
  if (winner && winner.lapsCompleted !== null) {
    for (const e of starters)
      if (e.lapsCompleted !== null && e.lapsCompleted > winner.lapsCompleted)
        issues.push({ level: "warning", code: "WINNER_LAPS", message: "An entry completed more laps than the winner.", entryId: e.id });
  }
  if (race.fastestLap?.entryId && !starters.some((e) => e.id === race.fastestLap!.entryId))
    issues.push({ level: "error", code: "FASTEST_NOT_STARTER", message: "The fastest-lap car is not a starter in this race." });
  if (race.fastestLap?.lap != null && raceLaps !== null && race.fastestLap.lap > raceLaps)
    issues.push({ level: "error", code: "FASTEST_LAP_NUMBER", message: "The fastest lap number is beyond the race distance." });

  // ── Cautions: the aggregate is the official total; details itemise it.
  const statusOf = (c: DataCategory) => race.dataStatus[c];
  const zeroOk = (c: DataCategory) => {
    const s = statusOf(c);
    return s !== undefined && zeroWhenNoneStatuses.has(s);
  };
  const cd = race.cautionDetails;
  if (race.cautions !== null && cd.length > race.cautions)
    issues.push({ level: "error", code: "CAUTION_DETAIL_EXCEEDS", message: `${cd.length} cautions are itemised but the official total is ${race.cautions}.` });
  const cdLaps = cd.every((c) => c.laps !== null) ? cd.reduce((s, c) => s + (c.laps ?? 0), 0) : null;
  if (race.cautionLaps !== null && cdLaps !== null && cdLaps > race.cautionLaps)
    issues.push({ level: "error", code: "CAUTION_LAPS_EXCEED", message: `Itemised caution laps (${cdLaps}) exceed the official total (${race.cautionLaps}).` });
  const cautions = race.cautions ?? (cd.length > 0 ? cd.length : zeroOk("CAUTIONS") ? 0 : null);
  const cautionLaps =
    race.cautionLaps ?? (cd.length > 0 && cdLaps !== null && (race.cautions === null || race.cautions === cd.length) ? cdLaps : cautions === 0 ? 0 : null);
  if (cautionLaps !== null && raceLaps !== null && cautionLaps > raceLaps)
    issues.push({ level: "error", code: "CAUTION_LAPS_RACE", message: "Caution laps exceed race laps." });

  // ── Red flags (never added to caution laps)
  const rf = race.redFlagDetails;
  const redFlags = rf.length > 0 ? rf.length : zeroOk("RED_FLAGS") ? 0 : null;
  const redFlagMinutes =
    redFlags === 0 ? 0 : rf.length > 0 && rf.every((r) => r.durationMinutes !== null) ? rf.reduce((s, r) => s + (r.durationMinutes ?? 0), 0) : null;

  // ── Weather
  const wo = race.weatherOutcome;
  const delayedOutcome = wo === "DELAYED" || wo === "DELAYED_AND_SHORTENED";
  if (race.weatherDelayCount !== null && race.delays.length > race.weatherDelayCount)
    issues.push({ level: "error", code: "DELAY_DETAIL_EXCEEDS", message: "More weather delays are itemised than the recorded total." });
  if (wo !== null && !delayedOutcome && wo !== "OTHER" && (race.delays.length > 0 || (race.weatherDelayCount ?? 0) > 0))
    issues.push({ level: "warning", code: "DELAY_OUTCOME", message: "Weather delays are recorded but the weather outcome does not say the race was delayed." });
  const weatherDelays =
    race.weatherDelayCount ?? (race.delays.length > 0 ? race.delays.length : wo !== null && !delayedOutcome && wo !== "OTHER" ? 0 : null);
  const delayMinutesFromDetail =
    race.delays.length > 0 && race.delays.every((d) => d.durationMinutes !== null)
      ? race.delays.reduce((s, d) => s + (d.durationMinutes ?? 0), 0)
      : null;
  const weatherMinutes =
    race.weatherDelayMinutes ??
    (weatherDelays === 0 ? 0 : weatherDelays !== null && race.delays.length === weatherDelays ? delayMinutesFromDetail : null);
  const isDelayed = wo === null ? (race.delays.length > 0 || (race.weatherDelayCount ?? 0) > 0 ? true : null) : delayedOutcome;
  const isShortened = wo === null ? null : wo === "SHORTENED" || wo === "DELAYED_AND_SHORTENED";
  if (isShortened === true && race.scheduledLaps !== null && race.actualLaps !== null && race.actualLaps >= race.scheduledLaps)
    issues.push({ level: "warning", code: "SHORTENED_FULL", message: "The race is marked shortened but ran its full scheduled laps." });
  const isPostponed = wo === null ? null : wo === "POSTPONED";
  const isCancelled = race.status === "CANCELLED" ? (wo === null ? null : wo === "CANCELLED") : wo === null ? null : false;

  // ── Leaders and lead changes (aggregate, or derived when laps led are complete / segments exist)
  const segs = [...race.leadSegments].sort((a, b) => a.fromLap - b.fromLap);
  let segLeaders: number | null = null;
  let segChanges: number | null = null;
  if (segs.length > 0) {
    const perEntry = new Map<string, number>();
    let changes = 0;
    let covered = 0;
    segs.forEach((s, i) => {
      perEntry.set(s.entryId, (perEntry.get(s.entryId) ?? 0) + (s.toLap - s.fromLap + 1));
      covered += s.toLap - s.fromLap + 1;
      if (i > 0) {
        if (s.fromLap <= segs[i - 1]!.toLap) issues.push({ level: "error", code: "SEGMENT_OVERLAP", message: `Lead segments overlap at lap ${s.fromLap}.` });
        if (s.entryId !== segs[i - 1]!.entryId) changes++;
      }
    });
    segLeaders = perEntry.size;
    if (race.actualLaps !== null && covered === race.actualLaps) segChanges = changes;
    for (const [entryId, laps] of perEntry) {
      const e = entries.find((x) => x.id === entryId);
      if (e && e.lapsLed !== null && e.lapsLed !== laps)
        issues.push({ level: "error", code: "SEGMENT_MISMATCH", message: `Lap-by-lap leaders give ${laps} laps led but the entry says ${e.lapsLed}.`, entryId });
    }
  }
  const derivedLeaders = ledComplete ? starters.filter((e) => (effLed(e) ?? 0) > 0).length : null;
  const leaders = race.leaders ?? segLeaders ?? derivedLeaders;
  if (race.leaders !== null && derivedLeaders !== null && race.leaders !== derivedLeaders)
    issues.push({ level: "warning", code: "LEADERS_MISMATCH", message: `The race says ${race.leaders} leaders but ${derivedLeaders} entries have laps led.` });
  const leadChanges = race.leadChanges ?? segChanges;
  if (leadChanges !== null && leaders !== null && leaders > 0 && leadChanges < leaders - 1)
    issues.push({ level: "error", code: "LEAD_CHANGES_LOW", message: `${leaders} different leaders need at least ${leaders - 1} lead changes.` });

  // ── Completeness: admin assessment, checked against the data.
  const gaps: Record<DataCategory, string[]> = {
    RESULTS: [], QUALIFYING: [], LAPS_LED: [], CAUTIONS: [], RED_FLAGS: [], WEATHER: [], FASTEST_LAP: [], PRIZE_MONEY: [],
  };
  const hasData: Record<DataCategory, boolean> = {
    RESULTS: entries.length > 0,
    QUALIFYING: entries.some((e) => e.qualifyingPosition !== null || e.startPosition !== null) || poleKnown,
    LAPS_LED:
      starters.some((e) => e.lapsLed !== null || e.ledLap != null) || race.leaders !== null || race.leadChanges !== null || !!race.mostLapsLedEntryId,
    CAUTIONS: race.cautions !== null || cd.length > 0,
    RED_FLAGS: rf.length > 0,
    WEATHER: wo !== null || race.delays.length > 0,
    FASTEST_LAP: race.fastestLap !== null,
    PRIZE_MONEY: entries.some((e) => e.prizeMoney !== null),
  };
  const count = (n: number, what: string) => (n > 0 ? [`${n} ${what}`] : []);
  gaps.RESULTS.push(
    ...count(entries.filter((e) => e.outcome === "UNKNOWN" && !isStart(e)).length, "entries with unknown outcome"),
    ...count(starters.filter((e) => e.finishPosition === null).length, "starters without a finish position"),
    ...count(starters.filter((e) => e.outcome === "STARTED" || e.outcome === "UNKNOWN").length, "starters whose running/out status is unknown"),
    ...count(starters.filter((e) => e.lapsCompleted === null).length, "starters without laps completed"),
  );
  if (entries.length === 0) gaps.RESULTS.push("No entries");
  gaps.QUALIFYING.push(...count(starters.filter((e) => e.startPosition === null).length, "starters without a start position"));
  if (!poleKnown) gaps.QUALIFYING.push("Pole winner unknown");
  if (race.actualLaps === null) gaps.LAPS_LED.push("Race laps unknown");
  else if (!ledComplete) gaps.LAPS_LED.push(`Laps led account for ${knownLed} of ${race.actualLaps} laps`);
  if (leadChanges === null) gaps.LAPS_LED.push("Lead changes unknown");
  if (starters.length > 0 && !mostLedKnown && !(ledComplete && maxKnownLed === 0)) gaps.LAPS_LED.push("Most-laps leader cannot be established");
  const undocumented = starters.filter((e) => facts.get(e.id)!.ledLap === null).length;
  if (undocumented > 0) gaps.LAPS_LED.push(`${undocumented} starters not documented as leading or not leading a lap`);
  if (cautions === null) gaps.CAUTIONS.push("Number of cautions unknown");
  if (cautionLaps === null) gaps.CAUTIONS.push("Caution laps unknown");
  if (cautions !== null && cd.length > 0 && cd.length < cautions) gaps.CAUTIONS.push(`${cd.length} of ${cautions} cautions itemised`);
  if (redFlags === null) gaps.RED_FLAGS.push("Red flags unknown");
  else if (redFlagMinutes === null) gaps.RED_FLAGS.push("Red-flag duration unknown");
  if (wo === null) gaps.WEATHER.push("Weather outcome unknown");
  if (isDelayed && weatherMinutes === null) gaps.WEATHER.push("Delay length unknown");
  if (!race.fastestLap) gaps.FASTEST_LAP.push("Fastest lap unknown");
  else if (race.fastestLap.timeSec === null && race.fastestLap.speedMph === null) gaps.FASTEST_LAP.push("Fastest lap time and speed unknown");
  gaps.PRIZE_MONEY.push(...count(entries.filter((e) => e.prizeMoney === null).length, "entries without prize money"));

  const completeness = {} as RaceStatOut["completeness"];
  for (const c of DATA_CATEGORIES) {
    const set = statusOf(c);
    let status: DataStatus;
    if (set) {
      status = set;
      if (set === "VERIFIED" && gaps[c].length > 0) {
        status = "INCOMPLETE";
        issues.push({ level: "warning", code: "VERIFIED_WITH_GAPS", message: `${c.replace("_", " ").toLowerCase()} is marked verified but has gaps: ${gaps[c].join("; ")}.` });
      }
    } else status = !hasData[c] ? "UNKNOWN" : gaps[c].length > 0 ? "INCOMPLETE" : "PROVISIONAL";
    completeness[c] = { status, set: !!set, gaps: gaps[c] };
  }

  return {
    race,
    entries,
    facts,
    poleKnown,
    stat: {
      raceId: race.id,
      seasonId,
      trackId: race.trackId,
      layoutId: race.layoutId,
      winnerEntryId: winner?.id ?? null,
      poleEntryId: poleId,
      starters: starters.length,
      cautions,
      cautionLaps,
      redFlags,
      redFlagMinutes,
      leaders,
      leadChanges,
      weatherDelays,
      weatherMinutes,
      isDelayed,
      isShortened,
      isPostponed,
      isCancelled,
      completeness,
      issues,
    },
  };
}
