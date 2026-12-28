import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import type { Db, Tx } from "@/lib/db";
import { ENGINE_VERSION, computeAll, computeSeries, reachedMinimumDistance } from "./engine";
export { computeSeries };
import { normalizeRules } from "./rules";
import { analyzeRace } from "./race";
import { scoreEntry, type PointsRules } from "./rules";
import type { DataCategory, DataStatus, EngineInput, EngineOutput, EntryInput, Outcome, RaceInput } from "./types";

/**
 * Database side of the engine: load canonical data → run the pure engine →
 * replace every derived table in ONE transaction. No other code writes the
 * derived tables. Works with the app's Prisma client or a script's own.
 */

type Client = Db | Tx;
const num = (d: Prisma.Decimal | number | null | undefined) => (d === null || d === undefined ? null : Number(d));


const RACE_INCLUDE = {
  pointsSystemOverride: true,
  weatherDelays: { orderBy: { sequence: "asc" } },
  cautionPeriods: { orderBy: { number: "asc" } },
  redFlags: { orderBy: { number: "asc" } },
  leadSegments: { orderBy: { fromLap: "asc" } },
  dataStatuses: true,
  season: { select: { year: true } },
} satisfies Prisma.RaceInclude;
type RaceRow = Prisma.RaceGetPayload<{ include: typeof RACE_INCLUDE }>;
type EntryRow = Prisma.RaceEntryGetPayload<object>;
const rules = (p: { kind: string; rules: Prisma.JsonValue } | null) => (p ? normalizeRules(p.kind, p.rules) : null);

function toRaceInput(r: RaceRow): RaceInput {
  return {
      id: r.id,
      seasonId: r.seasonId,
      round: r.round,
      sequence: r.sequence,
      trackId: r.trackId,
      layoutId: r.layoutId,
      status: r.status,
      published: r.resultsState === "PUBLISHED",
      countsForPoints: r.countsForPoints,
      countsForWins: r.countsForWins,
      countsForStats: r.countsForStats,
      pointsRulesOverride: rules(r.pointsSystemOverride),
      scheduledLaps: r.scheduledLaps,
      actualLaps: r.actualLaps,
      scheduledDistanceMiles: num(r.scheduledDistanceMiles),
      actualDistanceMiles: num(r.actualDistanceMiles),
      cautions: r.cautions,
      cautionLaps: r.cautionLaps,
      leadChanges: r.leadChanges,
      leaders: r.leaders,
      marginLaps: r.marginLaps,
      marginSeconds: num(r.marginSeconds),
      averageSpeedMph: num(r.averageSpeedMph),
      weatherOutcome: r.weatherOutcome,
      weatherDelayCount: r.weatherDelayCount,
      weatherDelayMinutes: r.weatherDelayMinutes,
      delays: r.weatherDelays.map((d) => ({ durationMinutes: d.durationMinutes })),
      cautionDetails: r.cautionPeriods.map((c) => ({ laps: c.laps })),
      redFlagDetails: r.redFlags.map((f) => ({ durationMinutes: f.durationMinutes })),
      leadSegments: r.leadSegments.map((s) => ({ entryId: s.entryId, fromLap: s.fromLap, toLap: s.toLap })),
      poleEntryId: r.poleEntryId,
      poleNotAwarded: r.poleNotAwarded,
      poleMethod: r.poleMethod,
      mostLapsLedEntryId: r.mostLapsLedEntryId,
      lapLeadersComplete: r.lapLeadersComplete,
      fastestLap:
        r.fastestLapEntryId || r.fastestLapTimeSec || r.fastestLapSpeedMph
          ? { entryId: r.fastestLapEntryId, timeSec: num(r.fastestLapTimeSec), speedMph: num(r.fastestLapSpeedMph), lap: r.fastestLapNumber }
          : null,
      dataStatus: Object.fromEntries(r.dataStatuses.map((d) => [d.category, d.status])) as Partial<Record<DataCategory, DataStatus>>,
    };
}

function toEntryInput(e: EntryRow): EntryInput {
  return {
      id: e.id,
      raceId: e.raceId,
      driverId: e.driverId,
      teamId: e.teamId,
      carNumber: e.carNumber,
      manufacturerId: e.manufacturerId,
      outcome: e.entryOutcome as Outcome,
      qualifyingPosition: e.qualifyingPosition,
      qualifyingSpeedMph: num(e.qualifyingSpeedMph),
      startPosition: e.startPosition,
      finishPosition: e.finishPosition,
      lapsCompleted: e.lapsCompleted,
      lapsLed: e.lapsLed,
      ledLap: e.ledLap,
      prizeMoney: num(e.prizeMoney),
      pointsEligible: e.pointsEligible,
    };
}

/** The universe clock decides which races have "happened" and may count. */
async function universeCutoff(client: Client) {
  const u = await client.universeSetting.findUnique({ where: { id: 1 } });
  const currentDate = u?.currentDate ?? new Date();
  return { currentDate, currentYear: currentDate.getUTCFullYear() };
}

/**
 * One engine input per series. Every series is computed on its own: a Grand
 * National race can never reach a Cup statistic, standing or record, and the
 * other way round. The premier series comes first.
 */
export async function loadEngineInputs(client: Client): Promise<EngineInput[]> {
  const all = await client.series.findMany({ orderBy: [{ isPremier: "desc" }, { sortOrder: "asc" }, { id: "asc" }] });
  const out: EngineInput[] = [];
  for (const series of all) {
    const input = await loadSeriesInput(client, series);
    if (input) out.push(input);
  }
  return out;
}

/** The premier series' input (kept for callers that only need the premier series). */
export async function loadEngineInput(client: Client): Promise<EngineInput | null> {
  const series = await client.series.findFirst({ where: { isPremier: true }, orderBy: { sortOrder: "asc" } });
  return series ? loadSeriesInput(client, series) : null;
}

async function loadSeriesInput(client: Client, series: { id: string; isPremier: boolean }): Promise<EngineInput | null> {
  const { currentDate, currentYear } = await universeCutoff(client);
  const seasons = await client.season.findMany({
    where: { seriesId: series.id, year: { lte: currentYear } },
    include: { driverPointsSystem: true, ownerPointsSystem: true, pointsAdjustments: { orderBy: { id: "asc" } } },
    orderBy: { year: "asc" },
  });
  // A series with no seasons adds nothing (and the premier series keeps its
  // stored rows exactly as before other series existed).
  if (!seasons.length && !series.isPremier) return null;
  const seasonIds = seasons.map((s) => s.id);
  const races = await client.race.findMany({
    where: {
      seasonId: { in: seasonIds },
      OR: [{ resultsState: "PUBLISHED" }, { status: "CANCELLED" }],
    },
    include: RACE_INCLUDE,
    orderBy: { id: "asc" },
  });
  // A race counts once the universe clock has passed it. Undated races count
  // when their season is already over.
  const happened = races.filter((r) => (r.date ? r.date.getTime() <= currentDate.getTime() : r.season.year < currentYear));
  const raceIds = happened.filter((r) => r.resultsState === "PUBLISHED").map((r) => r.id);
  const entries = await client.raceEntry.findMany({ where: { raceId: { in: raceIds } }, orderBy: { id: "asc" } });
  return {
    seriesId: series.id,
    keyPrefix: series.isPremier ? "" : `${series.id}|`,
    seasons: seasons.map((s) => ({
      id: s.id,
      year: s.year,
      seriesId: s.seriesId,
      complete: s.status === "COMPLETE",
      driverRules: rules(s.driverPointsSystem),
      ownerRules: rules(s.ownerPointsSystem),
      adjustments: s.pointsAdjustments.map((a) => ({
        id: a.id,
        championship: a.championship,
        personId: a.personId,
        teamId: a.teamId,
        carNumber: a.carNumber,
        raceId: a.raceId,
        delta: a.delta,
        reason: a.reason,
      })),
    })),
    races: happened.map(toRaceInput),
    entries: entries.map(toEntryInput),
  };
}

export function checksum(input: unknown) {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

const EMPTY: EngineOutput = { entryStats: [], raceStats: [], standings: [], statLines: [], eventAggregates: [], records: [] };

export function compute(input: EngineInput | null): EngineOutput {
  return input ? computeAll(input) : EMPTY;
}



const jsonReq = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
const json = (v: unknown) => (v === null || v === undefined ? Prisma.DbNull : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue));

/** Engine output → exact rows for the derived tables (also used by verify). */
export function toRows(o: EngineOutput) {
  return {
    entryStat: o.entryStats.map((e) => ({ ...e, pointsDetail: json(e.pointsDetail) })),
    raceStat: o.raceStats.map((r) => ({ ...r, completeness: jsonReq(r.completeness), issues: jsonReq(r.issues) })),
    standingsRow: o.standings,
    statLine: o.statLines.map((l) => ({ ...l, extra: jsonReq(l.extra) })),
    eventAggregate: o.eventAggregates.map((e) => ({ ...e, extra: jsonReq(e.extra) })),
    recordEntry: o.records.map((r) => ({ ...r, detail: json(r.detail) })),
  };
}

const DERIVED = ["entryStat", "raceStat", "standingsRow", "statLine", "eventAggregate", "recordEntry"] as const;

const TABLE: Record<(typeof DERIVED)[number], string> = { entryStat: "EntryStat", raceStat: "RaceStat", standingsRow: "StandingsRow", statLine: "StatLine", eventAggregate: "EventAggregate", recordEntry: "RecordEntry" };
/** Tables whose rows need an id of their own. */
const WITH_ID = new Set(["standingsRow", "recordEntry"]);

/**
 * Bulk insert: each chunk travels as one JSON parameter and PostgreSQL turns
 * it into rows. createMany sends every value as its own parameter, which made
 * a rebuild of a few seasons take most of a minute.
 */
async function insertRows(tx: Tx, table: (typeof DERIVED)[number], rows: readonly object[]) {
  if (!rows.length) return;
  const own = WITH_ID.has(table);
  const cols = [...(own ? ["id"] : []), ...Object.keys(rows[0]!)].map((c) => `"${c}"`).join(", ");
  for (let i = 0; i < rows.length; i += 2000) {
    const part = rows.slice(i, i + 2000).map((r) => (own ? { id: randomUUID(), ...r } : r));
    const body = JSON.stringify(part, (_k, v) => (v === Prisma.DbNull ? null : v));
    await tx.$executeRawUnsafe(`INSERT INTO "${TABLE[table]}" (${cols}) SELECT ${cols} FROM jsonb_populate_recordset(NULL::"${TABLE[table]}", $1::jsonb)`, body);
  }
}

/**
 * Standings are the largest table and a season's standings depend on that
 * season alone, so a season whose standings came out as they did last time
 * keeps its rows. Returns a checksum per season for the next rebuild.
 */
async function writeStandings(tx: Tx, rows: readonly { seasonId: string }[], full: boolean) {
  const seasons = new Map<string, { seasonId: string }[]>();
  for (const r of rows) {
    const list = seasons.get(r.seasonId);
    if (list) list.push(r);
    else seasons.set(r.seasonId, [r]);
  }
  const last = await tx.statsRun.findFirst({ where: { status: "SUCCEEDED" }, orderBy: { startedAt: "desc" }, select: { summary: true } });
  const before = ((last?.summary ?? {}) as { standingsBySeason?: Record<string, string> }).standingsBySeason ?? {};
  // The count catches rows removed along with a race or season since then.
  const stored = new Map((await tx.standingsRow.groupBy({ by: ["seasonId"], _count: true })).map((g) => [g.seasonId, g._count]));
  const sums: Record<string, string> = {};
  const keep: string[] = [];
  const write: object[] = [];
  for (const [id, list] of seasons) {
    sums[id] = checksum(list);
    if (!full && before[id] === sums[id] && stored.get(id) === list.length) keep.push(id);
    else for (const r of list) write.push(r);
  }
  await tx.standingsRow.deleteMany({ where: { seasonId: { notIn: keep } } });
  await insertRows(tx, "standingsRow", write);
  return sums;
}

/**
 * Recompute everything and replace the derived tables inside `tx`. Callers
 * pass the transaction that made the data change, so the change and its
 * statistics commit (or roll back) together.
 */
export async function rebuildStats(tx: Tx, trigger: string, options: { /** Rewrite every row, even those that look right (a manual rebuild). */ full?: boolean } = {}) {
  // Serialise rebuilds: a second one waits for the first to commit.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(7240192)`;
  const started = Date.now();
  const inputs = await loadEngineInputs(tx);
  const output = computeSeries(inputs);
  const input = inputs.length === 1 ? inputs[0] : inputs;
  const rows = toRows(output);
  for (const t of DERIVED) {
    if (t === "standingsRow") continue;
    await (tx[t] as unknown as { deleteMany: (a: object) => Promise<unknown> }).deleteMany({});
    await insertRows(tx, t, rows[t]);
  }
  const standingsBySeason = await writeStandings(tx, rows.standingsRow, options.full ?? false);
  const summary = {
    races: inputs.reduce((n, i) => n + i.races.length, 0),
    entries: inputs.reduce((n, i) => n + i.entries.length, 0),
    series: inputs.length,
    statLines: rows.statLine.length,
    standings: rows.standingsRow.length,
    records: rows.recordEntry.length,
    standingsBySeason,
    ms: Date.now() - started,
  };
  await tx.statsRun.create({
    data: { status: "SUCCEEDED", trigger: trigger.slice(0, 200), engineVersion: ENGINE_VERSION, inputChecksum: checksum(input), finishedAt: new Date(), summary },
  });
  return summary;
}

/** Long enough for a full rebuild of ~44 seasons. */
export const REBUILD_TX_OPTIONS = { timeout: 300_000, maxWait: 30_000 } as const;

// ───────────── verify ─────────────

type Row = Record<string, unknown>;

function normalize(v: unknown): unknown {
  if (v instanceof Prisma.Decimal) return Number(v);
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(normalize);
  if (v && typeof v === "object") {
    const out: Row = {};
    for (const k of Object.keys(v).sort()) {
      const x = (v as Row)[k];
      if (x !== undefined) out[k] = normalize(x);
    }
    return out;
  }
  return v;
}

const KEYS: Record<(typeof DERIVED)[number], (r: Row) => string> = {
  entryStat: (r) => String(r.entryId),
  raceStat: (r) => String(r.raceId),
  standingsRow: (r) => `${r.seasonId}|${r.championship}|${r.round}|${r.subjectKey}`,
  statLine: (r) => String(r.key),
  eventAggregate: (r) => String(r.key),
  recordEntry: (r) => `${r.seriesId}|${r.recordKey}|${r.period}|${r.trackId}|${r.layoutId}|${r.subjectType}|${r.subjectId}|${r.raceId}|${r.seasonId}`,
};

export interface Discrepancy {
  table: string;
  key: string;
  kind: "missing" | "unexpected" | "changed";
  fields?: { field: string; stored: unknown; expected: unknown }[];
}

/**
 * Recompute in memory and compare with what is stored. Read-only.
 */
export async function verifyStats(client: Db) {
  const inputs = await loadEngineInputs(client);
  const fresh = toRows(computeSeries(inputs));
  const input = inputs.length === 1 ? inputs[0] : inputs;
  const lastRun = await client.statsRun.findFirst({ where: { status: "SUCCEEDED" }, orderBy: { startedAt: "desc" } });
  const discrepancies: Discrepancy[] = [];
  const counts: Record<string, { stored: number; expected: number }> = {};
  for (const table of DERIVED) {
    const stored = (await (client[table] as unknown as { findMany: () => Promise<Row[]> }).findMany()).map((r) => {
      const { id: _id, ...rest } = r;
      void _id;
      return normalize(rest) as Row;
    });
    const expected = (fresh[table] as Row[]).map((r) => normalize(JSON.parse(JSON.stringify(r, (_k, v) => (v === Prisma.DbNull ? null : v)))) as Row);
    counts[table] = { stored: stored.length, expected: expected.length };
    const key = KEYS[table];
    const s = new Map(stored.map((r) => [key(r), r]));
    const e = new Map(expected.map((r) => [key(r), r]));
    for (const [k, exp] of e) {
      const got = s.get(k);
      if (!got) {
        discrepancies.push({ table, key: k, kind: "missing" });
        continue;
      }
      const fields = Object.keys(exp)
        .filter((f) => JSON.stringify(got[f] ?? null) !== JSON.stringify(exp[f] ?? null))
        .map((f) => ({ field: f, stored: got[f] ?? null, expected: exp[f] ?? null }));
      if (fields.length) discrepancies.push({ table, key: k, kind: "changed", fields });
    }
    for (const k of s.keys()) if (!e.has(k)) discrepancies.push({ table, key: k, kind: "unexpected" });
  }
  return {
    ok: discrepancies.length === 0 && !!lastRun,
    engineVersion: ENGINE_VERSION,
    lastRun: lastRun ? { at: lastRun.startedAt, engineVersion: lastRun.engineVersion, checksum: lastRun.inputChecksum, trigger: lastRun.trigger } : null,
    inputChecksum: checksum(input),
    staleVersion: lastRun ? lastRun.engineVersion !== ENGINE_VERSION : false,
    counts,
    discrepancies,
  };
}

// ───────────── single race (admin preview and publish validation) ─────────────

/**
 * Analyse one race exactly as the engine would if it were published:
 * validation issues, completeness and the points each entry would earn.
 * Used by the results grid (points preview) and by publishing.
 */
export async function analyzeOneRace(client: Client, raceId: string) {
  const r = await client.race.findUnique({
    where: { id: raceId },
    include: { ...RACE_INCLUDE, season: { select: { year: true, driverPointsSystem: true, ownerPointsSystem: true } } },
  });
  if (!r) return null;
  const entries = (await client.raceEntry.findMany({ where: { raceId }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] })).map(toEntryInput);
  const raceInput = { ...toRaceInput(r as unknown as RaceRow), published: true };
  const analysis = analyzeRace(raceInput, entries, r.seasonId);
  const driverRules = raceInput.pointsRulesOverride ?? rules(r.season.driverPointsSystem);
  const ownerRules = raceInput.pointsRulesOverride ?? rules(r.season.ownerPointsSystem) ?? driverRules;
  const pointsRace = r.countsForPoints && r.round !== null;
  type P = { driver: number | null; owner: number | null; driverMax: number | null; ownerMax: number | null; applicable: boolean; note?: string };
  const points = new Map<string, P>();
  for (const e of entries) {
    const f = analysis.facts.get(e.id)!;
    if (!pointsRace || !f.isStart || !e.pointsEligible) {
      points.set(e.id, { driver: null, owner: null, driverMax: null, ownerMax: null, applicable: false });
      continue;
    }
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
      scheduledDistanceMiles: raceInput.scheduledDistanceMiles,
      actualDistanceMiles: raceInput.actualDistanceMiles,
    };
    const score = (rules: PointsRules | null) => {
      if (!rules) return { total: null, max: null, note: undefined as string | undefined };
      const reached = reachedMinimumDistance(raceInput, rules.minimumDistanceForPoints ?? 0);
      if (reached === false) return { total: 0, max: 0, note: "Stopped before the minimum distance — no points" };
      if (reached === null) return { total: null, max: null, note: "Shortened race with no recorded distance — points unknown" };
      const s = scoreEntry(rules, ctx, { disqualified: f.isDq });
      return { total: s.total, max: s.max, note: undefined };
    };
    const d = score(driverRules);
    const o = score(ownerRules);
    points.set(e.id, { applicable: true, driver: d.total, owner: o.total, driverMax: d.max, ownerMax: o.max, note: d.note });
  }
  return { analysis, points, hasPointsSystem: !!driverRules, pointsRace };
}
