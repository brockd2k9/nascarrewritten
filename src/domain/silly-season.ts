import "server-only";
import { assertAliveFor, rejoinData, retireDriver, wronglyWithdrawn } from "./death";
import { assertTeamOpen, closeTeam, sellTeam } from "./team-changes";
import { joinSponsor, leaveSponsor } from "./sponsors";
import { enterFactory, switchTeamMake, withdrawFactory } from "./factories";
import { chiefsForOffseason, moveCrewChief, proposeHirings, universeJobs } from "./crew-chiefs";
import { addMakeLimit, addParityRule, changePointsSystem, trackJoins, trackLeaves } from "./rules-tracks";
import { scheduleDate } from "@/simulation/rules";
import type { SillyProspect, SillySchedule } from "@/simulation/silly-season";
import { factoryState } from "@/simulation/factories";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db, type Tx } from "@/lib/db";
import { displayName } from "@/lib/format";
import { DomainError } from "@/lib/validation/form";
import realSeasons from "@/simulation/data/real-seasons.json";
import { newSeed } from "@/simulation/rng";
import { finishScore, proposeSillySeason, type Form, type LineupChange, type Ride, type SillyInput } from "@/simulation/silly-season";
import { audited, type Actor, type ChangeLog } from "./audit";

/**
 * The offseason between two seasons, on the archive: builds the comparison
 * for src/simulation/silly-season.ts, files its suggestions as consequence
 * proposals, and applies an approved lineup change to the entry lists of the
 * races still to be run. Results are never touched.
 */

/** Real results per season: year → { drivers | teams: slug → [starts, wins, score] }. Reference only, never canon. */
type RealSeasons = Record<string, { drivers: Record<string, number[]>; teams: Record<string, number[]> } | undefined>;
const real = realSeasons as unknown as RealSeasons;
const toForm = (r: number[] | undefined): Form | null => (r ? { starts: r[0]!, wins: r[1]!, score: r[2]! } : null);

const season = z.number().int().min(1948).max(2200);
const car = z.string().min(1).max(10).nullable();
export const lineupChangeSchema = z.discriminatedUnion("lineup", [
  z.object({ lineup: z.literal("SWAP"), season, driverId: z.string(), otherDriverId: z.string() }),
  z.object({ lineup: z.literal("SEAT"), season, driverId: z.string(), teamId: z.string(), carNumber: car }),
  z.object({ lineup: z.literal("ADD"), season, driverId: z.string(), teamId: z.string().nullable(), carNumber: car, manufacturerId: z.string().nullable(), races: z.number().int().min(1).nullable() }),
  z.object({ lineup: z.literal("RACES"), season, driverId: z.string(), races: z.number().int().min(1), teamId: z.string().nullable(), carNumber: car }),
  z.object({ lineup: z.literal("SIT_OUT"), season, driverId: z.string() }),
  z.object({ lineup: z.literal("WITHDRAW_TEAM"), season, teamId: z.string(), carNumber: car }),
  z.object({ lineup: z.literal("RETIRE"), season, driverId: z.string() }),
  z.object({ lineup: z.literal("SELL"), season, teamId: z.string(), buyerId: z.string() }),
  z.object({ lineup: z.literal("CLOSE"), season, teamId: z.string() }),
  z.object({ lineup: z.literal("SPONSOR_JOIN"), season, teamId: z.string(), sponsorId: z.string() }),
  z.object({ lineup: z.literal("SPONSOR_LEAVE"), season, teamId: z.string(), sponsorId: z.string() }),
  z.object({ lineup: z.literal("MAKE_ENTER"), season, manufacturerId: z.string(), teamId: z.string().nullable() }),
  z.object({ lineup: z.literal("MAKE_WITHDRAW"), season, manufacturerId: z.string() }),
  z.object({ lineup: z.literal("TEAM_MAKE_SWITCH"), season, teamId: z.string(), fromManufacturerId: z.string().nullable(), toManufacturerId: z.string() }),
  z.object({ lineup: z.literal("RULE_MAKE_LIMIT"), season, manufacturerId: z.string() }),
  z.object({ lineup: z.literal("RULE_PARITY"), season }),
  z.object({ lineup: z.literal("RULE_POINTS"), season, pointsSystemId: z.string() }),
  z.object({ lineup: z.literal("TRACK_JOIN"), season, trackId: z.string(), date: z.string(), laps: z.number().int().positive().nullable(), name: z.string().min(1) }),
  z.object({ lineup: z.literal("TRACK_LEAVE"), season, trackId: z.string() }),
  z.object({ lineup: z.literal("CREW_CHIEF_MOVE"), season, personId: z.string(), fromTeamId: z.string().nullable(), toTeamId: z.string().nullable() }),
]);
export const LINEUP_KINDS = new Set(["DRIVER_TEAM_CHANGE", "DRIVER_RETIREMENT", "TEAM_ENTRY", "TEAM_CLOSURE", "TEAM_SALE", "SPONSORSHIP", "MANUFACTURER_CHANGE", "RULE_CHANGE", "TRACK_CHANGE", "CREW_CHIEF_CHANGE"]);

/** Races whose entry list may still change: scheduled, with no results. */
const openRaces = (year: number): Prisma.RaceWhereInput => ({
  season: { year, series: { isPremier: true } },
  status: { in: ["SCHEDULED", "POSTPONED"] },
  resultsState: { not: "PUBLISHED" },
  entries: { none: { finishPosition: { not: null } } },
});

type Client = Tx | typeof db;

function mainRide<T extends { teamId: string | null; carNumber: string | null; manufacturerId: string | null }>(entries: T[]): Ride | null {
  const rides = new Map<string, Ride>();
  for (const e of entries) {
    const key = `${e.teamId}|${e.carNumber}`;
    const r = rides.get(key);
    if (r) r.races++;
    else rides.set(key, { teamId: e.teamId, carNumber: e.carNumber, manufacturerId: e.manufacturerId, races: 1 });
  }
  return [...rides.values()].sort((a, b) => b.races - a.races || `${a.teamId}|${a.carNumber}`.localeCompare(`${b.teamId}|${b.carNumber}`))[0] ?? null;
}
const group = <T,>(rows: T[], key: (r: T) => string | null) => {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (!k) continue;
    const list = out.get(k);
    if (list) list.push(r);
    else out.set(k, [r]);
  }
  return out;
};

const entrySelect = { driverId: true, teamId: true, carNumber: true, manufacturerId: true, raceId: true, finishPosition: true } as const;

export interface OffseasonState { races: number; completed: number; nextRaces: number; nextEntries: number; ready: string | null }

/** Whether the offseason after `year` can be worked on, and if not, why. */
export async function offseasonState(client: Client, year: number): Promise<OffseasonState> {
  const points = { season: { year, series: { isPremier: true } }, countsForPoints: true, status: { not: "CANCELLED" } } satisfies Prisma.RaceWhereInput;
  const [races, completed, nextRaces, nextEntries] = await Promise.all([
    client.race.count({ where: points }),
    client.race.count({ where: { ...points, resultsState: "PUBLISHED" } }),
    client.race.count({ where: openRaces(year + 1) }),
    client.raceEntry.count({ where: { race: openRaces(year + 1), driverId: { not: null }, entryOutcome: { not: "WITHDRAWN" } } }),
  ]);
  const ready = !races
    ? `There is no ${year} season with races.`
    : completed < races
      ? `${year} is not finished: ${completed} of ${races} points races have results. Simulate the season, approve it and enter it in the archive first.`
      : !nextEntries
        ? `${year + 1} has no lineup to change (no entries in races still to be run).`
        : null;
  return { races, completed, nextRaces, nextEntries, ready };
}

export async function buildSillyInput(client: Client, year: number, seed: string): Promise<SillyInput> {
  const [ran, next, decided] = await Promise.all([
    client.raceEntry.findMany({
      where: { driverId: { not: null }, finishPosition: { not: null }, race: { season: { year, series: { isPremier: true } }, countsForPoints: true, resultsState: "PUBLISHED" } },
      select: entrySelect,
    }),
    client.raceEntry.findMany({ where: { driverId: { not: null }, entryOutcome: { not: "WITHDRAWN" }, race: { ...openRaces(year + 1), countsForPoints: true } }, select: entrySelect }),
    client.consequenceProposal.findMany({ where: { affectedYears: { hasSome: [year, year + 1] }, kind: { in: [...LINEUP_KINDS] as never[] } }, select: { status: true, payload: true, personId: true, person2Id: true, teamId: true, kind: true } }),
  ]);
  // A driver who has died by the end of the season takes no part in the offseason.
  const people = await client.person.findMany({
    where: {
      id: { in: [...new Set([...ran, ...next].map((e) => e.driverId!))] },
      OR: [{ deathDate: null }, { deathDate: { gte: new Date(Date.UTC(year + 1, 0, 1)) } }],
      // ...nor does one who has retired.
      AND: [{ OR: [{ retiredAfterYear: null }, { retiredAfterYear: { gt: year } }] }],
    },
    select: { id: true, slug: true, firstName: true, lastName: true, suffix: true, birthDate: true, birthDatePrecision: true },
  });
  const seasonsBy = new Map(
    (await client.entryStat.groupBy({ by: ["driverId", "seasonId"], where: { isStart: true, driverId: { in: people.map((p) => p.id) }, seasonId: { in: (await client.season.findMany({ where: { year: { lte: year }, series: { isPremier: true } }, select: { id: true } })).map((x) => x.id) } } }))
      .reduce((m, r) => m.set(r.driverId!, (m.get(r.driverId!) ?? 0) + 1), new Map<string, number>()),
  );
  const teams = await client.team.findMany({
    where: { id: { in: [...new Set([...ran, ...next].map((e) => e.teamId).filter((x): x is string => !!x))] } },
    select: {
      id: true,
      slug: true,
      name: true,
      // Principal owners at the end of the season.
      ownerships: {
        where: { role: { in: ["PRINCIPAL", "CO_OWNER"] }, AND: [{ OR: [{ startDate: null }, { startDate: { lte: new Date(Date.UTC(year, 11, 31)) } }] }, { OR: [{ endDate: null }, { endDate: { gte: new Date(Date.UTC(year, 11, 31)) } }] }] },
        select: { personId: true, person: { select: { firstName: true, lastName: true, suffix: true, birthDate: true, birthDatePrecision: true, deathDate: true } } },
      },
    },
  });
  const field = new Map<string, number>();
  for (const e of ran) field.set(e.raceId, Math.max(field.get(e.raceId) ?? 0, e.finishPosition!));
  const form = (rows: typeof ran = []): Form => ({
    starts: rows.length,
    wins: rows.filter((e) => e.finishPosition === 1).length,
    score: rows.reduce((n, e) => n + finishScore(e.finishPosition!, field.get(e.raceId)!), 0),
  });
  const ranBy = group(ran, (e) => e.driverId);
  const nextBy = group(next, (e) => e.driverId);
  const ranTeam = group(ran, (e) => e.teamId);
  const nextTeam = group(next, (e) => e.teamId);
  const changed = new Set<string>();
  const settled = new Set<string>();
  for (const p of decided) {
    const c = lineupChangeSchema.safeParse(p.payload);
    if (!c.success) continue;
    if (c.data.season === year && p.status === "APPROVED") for (const id of [p.personId, p.person2Id]) if (id) changed.add(id);
    if (c.data.season === year + 1) {
      const sponsorId = "sponsorId" in c.data ? c.data.sponsorId : null;
      const makeId = "manufacturerId" in c.data && (c.data.lineup === "MAKE_ENTER" || c.data.lineup === "MAKE_WITHDRAW") ? c.data.manufacturerId : null;
      const signed = c.data.lineup === "MAKE_ENTER" ? c.data.teamId : null;
      const ruleKey = c.data.lineup === "RULE_MAKE_LIMIT" ? `rule-limit:${c.data.manufacturerId}` : c.data.lineup === "RULE_PARITY" ? "rule-parity" : null;
      const trackId = c.data.lineup === "TRACK_JOIN" || c.data.lineup === "TRACK_LEAVE" ? c.data.trackId : null;
      const chiefTeam = c.data.lineup === "CREW_CHIEF_MOVE" && c.data.toTeamId ? `chief-team:${c.data.toTeamId}` : null;
      const switched = c.data.lineup === "TEAM_MAKE_SWITCH" ? `switch:${c.data.teamId}` : signed ? `switch:${signed}` : null;
      for (const id of [p.personId, p.person2Id, p.kind === "TEAM_CLOSURE" || p.kind === "TEAM_SALE" ? p.teamId : null, sponsorId, makeId, signed, ruleKey, trackId, chiefTeam, switched]) if (id) settled.add(id);
    }
  }
  // Sponsors: those backing each team at the end of the season, and the approved ones free to join.
  const endOfYear = { startYear: { lte: year }, OR: [{ endYear: null }, { endYear: { gte: year } }] };
  const [sponsorships, freeSponsors] = await Promise.all([
    client.teamSponsorship.findMany({ where: endOfYear, select: { teamId: true, startYear: true, sponsor: { select: { id: true, name: true, lastYear: true } } } }),
    client.sponsor.findMany({ where: { status: "APPROVED", sponsorships: { none: { startYear: { lte: year + 1 }, OR: [{ endYear: null }, { endYear: { gte: year + 1 } }] } } }, select: { id: true, name: true, firstYear: true, lastYear: true } }),
  ]);
  const sponsorsOf = group(sponsorships, (s) => s.teamId);
  // Manufacturers: their season, their years in the register, and factory changes in this universe.
  const [makeRows, factoryRows] = await Promise.all([
    client.manufacturer.findMany({ select: { id: true, name: true, firstYear: true, lastYear: true } }),
    client.manufacturerChange.findMany({ where: { year: { lte: year + 1 } }, select: { manufacturerId: true, year: true, move: true } }),
  ]);
  const ranMake = group(ran, (e) => e.manufacturerId);
  const factoryOf = group(factoryRows, (r) => r.manufacturerId);
  const [ruleRows, schedule, crewChiefs] = await Promise.all([
    client.ruleChange.findMany({ select: { kind: true, year: true, endYear: true, manufacturerId: true } }),
    scheduleInput(client, year),
    chiefsForOffseason(client, year),
  ]);
  const makeOfTeam = (teamId: string) => {
    const counts = group(nextTeam.get(teamId) ?? [], (e) => e.manufacturerId);
    return [...counts].filter(([id]) => id).sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? null;
  };
  const ref = real[year];
  return {
    year,
    seed,
    races: field.size,
    drivers: people.map((p) => ({
      id: p.id,
      name: displayName(p),
      universe: form(ranBy.get(p.id)),
      real: toForm(ref?.drivers[p.slug]),
      ride: mainRide(ranBy.get(p.id) ?? []),
      next: mainRide(nextBy.get(p.id) ?? []),
      nextRaces: nextBy.get(p.id)?.length ?? 0,
      age: p.birthDate && p.birthDatePrecision !== "UNKNOWN" ? year - p.birthDate.getUTCFullYear() : null,
      seasons: seasonsBy.get(p.id) ?? 0,
    })),
    teams: teams.map((t) => ({
      id: t.id,
      name: t.name,
      ownerIds: t.ownerships.map((o) => o.personId),
      owners: t.ownerships.map((o) => ({
        id: o.personId,
        name: displayName(o.person),
        age: o.person.birthDate && o.person.birthDatePrecision !== "UNKNOWN" ? year - o.person.birthDate.getUTCFullYear() : null,
        dead: !!o.person.deathDate && o.person.deathDate <= new Date(Date.UTC(year, 11, 31)),
      })),
      universe: form(ranTeam.get(t.id)),
      real: toForm(ref?.teams[t.slug]),
      nextCars: [...group(nextTeam.get(t.id) ?? [], (e) => e.carNumber ?? "?")].map(([n, rows]) => ({ carNumber: n === "?" ? null : n, races: rows.length })),
      sponsors: (sponsorsOf.get(t.id) ?? []).map((s) => ({ id: s.sponsor.id, name: s.sponsor.name, since: s.startYear, lastYear: s.sponsor.lastYear })),
      makeId: makeOfTeam(t.id),
    })),
    makes: makeRows.map((m) => ({
      id: m.id,
      name: m.name,
      universe: form(ranMake.get(m.id)),
      raced: (ranMake.get(m.id)?.length ?? 0) > 0,
      firstYear: m.firstYear,
      lastYear: m.lastYear,
      state: factoryState(factoryOf.get(m.id) ?? [], year + 1),
    })),
    rules: ruleRows,
    schedule,
    crewChiefs,
    changedDriverIds: [...changed],
    settledIds: [...settled],
    sponsors: freeSponsors,
    prospects: await prospectsFor(client, year, nextBy),
  };
}

/**
 * Second-series (Grand National) drivers' seasons, for Cup opportunities:
 * published points races only, alive and not retired at the end of the year.
 */
async function prospectsFor(client: Client, year: number, cupNext: Map<string | null, unknown[]>): Promise<SillyProspect[]> {
  const out: SillyProspect[] = [];
  for (const series of await client.series.findMany({ where: { isPremier: false }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, shortName: true } })) {
    const season = await client.season.findUnique({ where: { seriesId_year: { seriesId: series.id, year } }, select: { id: true } });
    if (!season) continue;
    const ran = await client.raceEntry.findMany({
      where: { driverId: { not: null }, finishPosition: { not: null }, race: { seasonId: season.id, countsForPoints: true, resultsState: "PUBLISHED" } },
      select: entrySelect,
    });
    if (!ran.length) continue;
    const field = new Map<string, number>();
    for (const e of ran) field.set(e.raceId, Math.max(field.get(e.raceId) ?? 0, e.finishPosition!));
    const [people, standings] = await Promise.all([
      client.person.findMany({
        where: {
          id: { in: [...new Set(ran.map((e) => e.driverId!))] },
          OR: [{ deathDate: null }, { deathDate: { gte: new Date(Date.UTC(year + 1, 0, 1)) } }],
          AND: [{ OR: [{ retiredAfterYear: null }, { retiredAfterYear: { gt: year } }] }],
        },
        select: { id: true, firstName: true, lastName: true, suffix: true },
      }),
      client.standingsRow.findMany({ where: { seasonId: season.id, championship: "DRIVER", isFinal: true, driverId: { not: null } }, select: { driverId: true, position: true } }),
    ]);
    const position = new Map(standings.map((r) => [r.driverId!, r.position]));
    const by = group(ran, (e) => e.driverId);
    const rides = new Map(people.map((p) => [p.id, mainRide(by.get(p.id) ?? [])]));
    const teamNames = new Map((await client.team.findMany({ where: { id: { in: [...rides.values()].map((r) => r?.teamId).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    for (const p of people) {
      const rows = by.get(p.id) ?? [];
      const ride = rides.get(p.id) ?? null;
      out.push({
        id: p.id,
        name: displayName(p),
        form: { starts: rows.length, wins: rows.filter((e) => e.finishPosition === 1).length, score: rows.reduce((n, e) => n + finishScore(e.finishPosition!, field.get(e.raceId)!), 0) },
        position: position.get(p.id) ?? null,
        races: field.size,
        ride,
        teamName: ride?.teamId ? (teamNames.get(ride.teamId) ?? null) : null,
        cupNextRaces: cupNext.get(p.id)?.length ?? 0,
        series: series.shortName ?? series.name,
      });
    }
  }
  return out;
}

/** The next season's schedule, this season's fatal accidents by track, and the real tracks that could join. */
async function scheduleInput(client: Client, year: number): Promise<SillySchedule | undefined> {
  const season = year + 1;
  const premier = { series: { isPremier: true } };
  const nextRaces = await client.race.findMany({ where: { season: { year: season, ...premier }, status: { not: "CANCELLED" } }, select: { date: true, track: { select: { id: true, name: true, closedYear: true } } } });
  if (!nextRaces.length) return undefined;
  const onNext = new Set(nextRaces.map((r) => r.track.id));
  const taken = nextRaces.map((r) => r.date?.toISOString().slice(0, 10)).filter((d): d is string => !!d);
  const deaths = await client.raceEntry.findMany({
    where: { finishStatusText: "Fatal accident", race: { season: { year, ...premier }, resultsState: "PUBLISHED" } },
    select: { driver: { select: { firstName: true, lastName: true, suffix: true } }, race: { select: { track: { select: { id: true, name: true } } } } },
  });
  const around = await client.race.findMany({
    where: { season: { year: { gte: year - 4, lte: season + 5 }, ...premier }, status: { not: "CANCELLED" }, trackId: { notIn: [...onNext] } },
    select: { name: true, date: true, scheduledLaps: true, season: { select: { year: true } }, track: { select: { id: true, name: true, openedYear: true, closedYear: true } } },
    orderBy: { date: "asc" },
  });
  const candidates: SillySchedule["candidates"] = [];
  for (const [trackId, rows] of group(around, (r) => r.track.id)) {
    const t = rows[0]!.track;
    if (t.closedYear != null && t.closedYear < season) continue;
    const before = rows.filter((r) => r.season.year <= year);
    const after = rows.filter((r) => r.season.year > season);
    const ref = before.length ? before[before.length - 1]! : t.openedYear != null && t.openedYear <= season ? after[0] : undefined;
    if (!ref?.date) continue;
    candidates.push({
      id: trackId,
      name: t.name,
      why: before.length ? "RETURN" : "EARLY",
      lastYear: before.length ? ref.season.year : null,
      laterYear: before.length ? null : ref.season.year,
      date: scheduleDate(ref.date.toISOString().slice(0, 10), season, taken),
      laps: ref.scheduledLaps,
      raceName: ref.name,
    });
  }
  return {
    next: [...new Map(nextRaces.map((r) => [r.track.id, r.track])).values()],
    deaths: deaths.map((d) => ({ trackId: d.race.track.id, trackName: d.race.track.name, driverName: displayName(d.driver!) })),
    candidates,
  };
}

const isGenerated = (payload: unknown) => !!payload && typeof payload === "object" && (payload as { source?: string }).source === "SILLY_SEASON";

/**
 * Suggest the moves of the offseason after `year`. Suggestions from an
 * earlier run that nobody has acted on are replaced; decided, deferred and
 * hand-made ones stay, and nobody in them is suggested again.
 */
export async function runSillySeason(actor: Actor, year: number, seedInput: string | null): Promise<number> {
  const seed = seedInput || newSeed();
  return audited(
    actor,
    `Silly season after ${year}: suggested moves`,
    async (tx, log) => {
      const state = await offseasonState(tx, year);
      if (state.ready) throw new DomainError(state.ready);
      const locked = await tx.season.count({ where: { year: year + 1, series: { isPremier: true }, isLocked: true } });
      if (locked) throw new DomainError(`The ${year + 1} season is locked.`);
      const stale = (await tx.consequenceProposal.findMany({ where: { status: "PROPOSED", seasonYear: year + 1, runId: null, kind: { in: [...LINEUP_KINDS] as never[] } } })).filter((p) => isGenerated(p.payload));
      for (const p of stale) {
        await tx.consequenceProposal.delete({ where: { id: p.id } });
        await log.deleted("ConsequenceProposal", p);
      }
      const proposals = proposeSillySeason(await buildSillyInput(tx, year, seed));
      for (const { change, influences, ...p } of proposals) {
        const row = await tx.consequenceProposal.create({
          data: { ...p, influences: { ...influences, seed } as Prisma.InputJsonValue, payload: { ...change, source: "SILLY_SEASON" }, seasonYear: year + 1, affectedYears: [year + 1] },
        });
        await log.created("ConsequenceProposal", row);
      }
      // Free crew chiefs and the teams that need one.
      await proposeHirings(tx, log, seed);
      return proposals.length;
    },
    { reason: `Seed ${seed}`, rebuildStats: async () => false },
  );
}

/** Apply an approved lineup change to every race of its season still to be run. */
export async function applyLineupChange(tx: Tx, log: ChangeLog, c: LineupChange, proposalId: string | null = null): Promise<void> {
  // A sponsor joins or leaves a team (from the approved register only).
  if (c.lineup === "SPONSOR_JOIN") {
    await joinSponsor(tx, log, c.teamId, c.sponsorId, c.season, proposalId);
    return;
  }
  if (c.lineup === "SPONSOR_LEAVE") {
    await leaveSponsor(tx, log, c.teamId, c.sponsorId, c.season, proposalId);
    return;
  }
  // A factory program enters (perhaps signing a team) or withdraws.
  if (c.lineup === "MAKE_ENTER") {
    await enterFactory(tx, log, c.manufacturerId, c.teamId, c.season, proposalId, null);
    return;
  }
  if (c.lineup === "TEAM_MAKE_SWITCH") return switchTeamMake(tx, log, c, proposalId, null);
  if (c.lineup === "MAKE_WITHDRAW") {
    await withdrawFactory(tx, log, c.manufacturerId, c.season, proposalId, null);
    return;
  }
  // Rules and the schedule.
  if (c.lineup === "RULE_MAKE_LIMIT") return addMakeLimit(tx, log, c.manufacturerId, c.season, proposalId);
  if (c.lineup === "RULE_PARITY") return addParityRule(tx, log, c.season, proposalId);
  if (c.lineup === "RULE_POINTS") return changePointsSystem(tx, log, c.pointsSystemId, c.season, proposalId);
  if (c.lineup === "TRACK_LEAVE") return trackLeaves(tx, log, c.trackId, c.season, proposalId);
  if (c.lineup === "TRACK_JOIN") return trackJoins(tx, log, c, proposalId);
  if (c.lineup === "CREW_CHIEF_MOVE") return moveCrewChief(tx, log, c, proposalId);
  // A retirement: out of this season and every later one (the races still to be run).
  if (c.lineup === "RETIRE") {
    await retireDriver(tx, log, c.driverId, c.season - 1);
    return;
  }
  // A team sold (its entries stay) or closed for good (out of every later race still to be run).
  if (c.lineup === "SELL") {
    await sellTeam(tx, log, c.teamId, c.buyerId, c.season);
    return;
  }
  if (c.lineup === "CLOSE") {
    await closeTeam(tx, log, c.teamId, c.season);
    return;
  }
  const races = await tx.race.findMany({ where: openRaces(c.season), select: { id: true, entries: true }, orderBy: { sequence: "asc" } });
  if (!races.length) throw new DomainError(`${c.season} has no races still to be run.`);
  const altered = { canonStatus: "ALTERED" as const };
  let changes = 0;
  type Entry = (typeof races)[number]["entries"][number];
  const drive = async (e: Entry, driverId: string) => {
    await assertAliveFor(tx, e.raceId, [driverId]);
    // A car withdrawn because its last driver died or retired races again with its new driver.
    const rejoin = e.driverId !== driverId ? rejoinData(e) : null;
    const after = await tx.raceEntry.update({ where: { id: e.id }, data: { driverId, recordedDriverName: null, substituteForId: null, ...rejoin, ...altered } });
    await log.updated("RaceEntry", e, after);
    changes++;
  };
  const remove = async (e: Entry) => {
    await tx.raceEntry.delete({ where: { id: e.id } });
    await log.deleted("RaceEntry", e);
    changes++;
  };
  if ("driverId" in c) {
    const ids = "otherDriverId" in c ? [c.driverId, c.otherDriverId] : [c.driverId];
    if (new Set(ids).size !== ids.length) throw new DomainError("Choose two different drivers.");
    if ((await tx.person.count({ where: { id: { in: ids } } })) !== ids.length) throw new DomainError("The driver is no longer in the register.");
  }

  if (c.lineup === "SWAP") {
    const all = races.flatMap((r) => r.entries);
    for (const id of [c.driverId, c.otherDriverId]) if (!all.some((e) => e.driverId === id)) throw new DomainError(`One of the two drivers has no ${c.season} entries left to trade.`);
    for (const e of all) {
      if (e.driverId === c.driverId) await drive(e, c.otherDriverId);
      else if (e.driverId === c.otherDriverId) await drive(e, c.driverId);
    }
  } else if (c.lineup === "SEAT") {
    for (const r of races) {
      await assertTeamOpen(tx, r.id, c.teamId);
      const seat = r.entries.find((e) => e.teamId === c.teamId && (c.carNumber == null || e.carNumber === c.carNumber));
      if (!seat || seat.driverId === c.driverId) continue;
      for (const e of r.entries) if (e.driverId === c.driverId) await remove(e);
      await drive(seat, c.driverId);
    }
  } else if (c.lineup === "ADD") {
    // n races spread evenly over the schedule.
    const n = Math.min(c.races ?? races.length, races.length);
    const chosen = Array.from({ length: n }, (_, i) => races[Math.floor((i * races.length) / n)]!);
    for (const r of chosen) {
      if (r.entries.some((e) => e.driverId === c.driverId)) continue;
      await assertAliveFor(tx, r.id, [c.driverId]);
      await assertTeamOpen(tx, r.id, c.teamId);
      const taken = c.carNumber != null && r.entries.some((e) => e.carNumber === c.carNumber);
      const row = await tx.raceEntry.create({
        data: { raceId: r.id, driverId: c.driverId, teamId: c.teamId, carNumber: taken ? null : c.carNumber, manufacturerId: c.manufacturerId, sortOrder: Math.max(-1, ...r.entries.map((e) => e.sortOrder)) + 1, ...altered },
      });
      await log.created("RaceEntry", row);
      changes++;
    }
  } else if (c.lineup === "RACES") {
    changes += await setRaceCount(tx, log, c);
  } else if (c.lineup === "SIT_OUT" || c.lineup === "WITHDRAW_TEAM") {
    for (const e of races.flatMap((r) => r.entries)) {
      if (c.lineup === "SIT_OUT" ? e.driverId === c.driverId : e.teamId === c.teamId && (c.carNumber == null || e.carNumber === c.carNumber)) await remove(e);
    }
  }
  if (!changes) throw new DomainError(`Nothing in the ${c.season} lineup matches this change any more. Modify or reject the proposal.`);
}

/** Season lineup: each driver's main ride and races entered, in races still to be run. */
/** The season's points races for one driver: those still open with the driver's entries, and how many were already run. */
async function pointsEntries(tx: Tx, year: number, driverId: string) {
  const [races, all] = await Promise.all([
    tx.race.findMany({ where: { ...openRaces(year), countsForPoints: true }, select: { id: true, entries: true }, orderBy: { sequence: "asc" } }),
    tx.raceEntry.findMany({ where: { driverId, entryOutcome: { not: "WITHDRAWN" }, race: { season: { year, series: { isPremier: true } }, countsForPoints: true } }, select: { raceId: true } }),
  ]);
  const open = races.map((r) => ({ ...r, mine: r.entries.filter((e) => e.driverId === driverId && e.entryOutcome !== "WITHDRAWN") }));
  const ids = new Set(open.map((r) => r.id));
  return { open, done: new Set(all.map((e) => e.raceId).filter((id) => !ids.has(id))).size };
}

/** `n` of the rows, spread evenly from the first on. */
const spread = <T,>(rows: T[], n: number) => Array.from({ length: Math.min(n, rows.length) }, (_, i) => rows[Math.floor((i * rows.length) / Math.min(n, rows.length))]!);

/** Set how many points races a driver runs. Non-points races are left as they are. Returns the number of entries changed. */
async function setRaceCount(tx: Tx, log: ChangeLog, c: Extract<LineupChange, { lineup: "RACES" }>): Promise<number> {
  const { open, done } = await pointsEntries(tx, c.season, c.driverId);
  const target = Math.min(Math.max(c.races - done, 0), open.length);
  const entered = open.filter((r) => r.mine.length);
  let changes = 0;
  if (target < entered.length) {
    const keep = new Set(spread(entered, target).map((r) => r.id));
    for (const e of entered.filter((r) => !keep.has(r.id)).flatMap((r) => r.mine)) {
      await tx.raceEntry.delete({ where: { id: e.id } });
      await log.deleted("RaceEntry", e);
      changes++;
    }
    return changes;
  }
  if (target === entered.length) return 0;
  // The ride for the added races: the one asked for, else the usual one this season, else last season's.
  const mine = entered.flatMap((r) => r.mine);
  const before = mine.length ? mine : await tx.raceEntry.findMany({ where: { driverId: c.driverId, race: { season: { year: c.season - 1, series: { isPremier: true } } } } });
  const usual = mainRide(before);
  const teamId = c.teamId ?? usual?.teamId ?? null;
  const sameTeam = teamId === (usual?.teamId ?? null);
  const carNumber = c.carNumber ?? (sameTeam ? (usual?.carNumber ?? null) : null);
  const mate = open.flatMap((r) => r.entries).find((e) => e.teamId !== null && e.teamId === teamId);
  const like = mine.find((e) => e.teamId === teamId) ?? mate;
  const manufacturerId = like?.manufacturerId ?? usual?.manufacturerId ?? null;
  const free = open.filter((r) => !r.entries.some((e) => e.driverId === c.driverId));
  const taken = (r: (typeof open)[number]) => carNumber !== null && r.entries.some((e) => e.carNumber === carNumber && e.entryOutcome !== "WITHDRAWN");
  // Races where the car number is free come first.
  const need = target - entered.length;
  const easy = spread(free.filter((r) => !taken(r)), need);
  for (const r of [...easy, ...spread(free.filter(taken), need - easy.length)]) {
    await assertAliveFor(tx, r.id, [c.driverId]);
    await assertTeamOpen(tx, r.id, teamId);
    const row = await tx.raceEntry.create({
      data: {
        raceId: r.id, driverId: c.driverId, teamId, carNumber: taken(r) ? null : carNumber, manufacturerId, sponsor: like?.sponsor ?? null, crewChiefId: like?.crewChiefId ?? null,
        sortOrder: Math.max(-1, ...r.entries.map((e) => e.sortOrder)) + 1, canonStatus: "ALTERED",
      },
    });
    await log.created("RaceEntry", row);
    changes++;
  }
  return changes;
}

export async function lineup(client: Client, year: number) {
  const rows = await client.raceEntry.findMany({
    where: { driverId: { not: null }, race: { ...openRaces(year), countsForPoints: true } },
    select: { ...entrySelect, canonStatus: true, driver: { select: { firstName: true, lastName: true, suffix: true } }, team: { select: { name: true } }, manufacturer: { select: { name: true } } },
  });
  return [...group(rows, (e) => e.driverId)]
    .map(([driverId, list]) => {
      const ride = mainRide(list)!;
      const e = list.find((x) => x.teamId === ride.teamId && x.carNumber === ride.carNumber)!;
      return { driverId, name: displayName(e.driver!), team: e.team?.name ?? null, teamId: ride.teamId, carNumber: ride.carNumber, make: e.manufacturer?.name ?? null, races: list.length, changed: list.some((x) => x.canonStatus === "ALTERED") };
    })
    .sort((a, b) => b.races - a.races || a.name.localeCompare(b.name));
}

export interface OwnMove { season: number; move: "SWAP" | "SEAT" | "ADD" | "RACES" | "SIT_OUT" | "RETIRE" | "WITHDRAW_TEAM" | "SELL" | "CLOSE" | "SPONSOR_JOIN" | "SPONSOR_LEAVE" | "MAKE_ENTER" | "MAKE_WITHDRAW" | "RULE_MAKE_LIMIT" | "RULE_PARITY" | "RULE_POINTS" | "TRACK_JOIN" | "TRACK_LEAVE" | "CREW_CHIEF_MOVE" | "TEAM_MAKE_SWITCH"; driverId: string | null; otherDriverId: string | null; teamId: string | null; carNumber: string | null; races?: number | null; sponsorId?: string | null; manufacturerId?: string | null; pointsSystemId?: string | null; trackId?: string | null; raceDate?: string | null; laps?: number | null; raceName?: string | null; crewChiefId?: string | null; reason: string }

/** A move the administrator writes; it waits for approval like any other. */
export async function proposeOwnMove(actor: Actor, m: OwnMove) {
  const need = <T,>(v: T | null, what: string): T => {
    if (v == null) throw new DomainError(`Choose ${what}.`);
    return v;
  };
  return audited(actor, `Silly season: own move for ${m.season}`, async (tx, log) => {
    const person = async (id: string) => displayName(await tx.person.findUniqueOrThrow({ where: { id }, select: { firstName: true, lastName: true, suffix: true } }));
    const teamName = async (id: string) => (await tx.team.findUniqueOrThrow({ where: { id }, select: { name: true } })).name;
    const s = m.season;
    let kind: "DRIVER_TEAM_CHANGE" | "DRIVER_RETIREMENT" | "TEAM_ENTRY" | "TEAM_CLOSURE" | "TEAM_SALE" | "SPONSORSHIP" | "MANUFACTURER_CHANGE" | "RULE_CHANGE" | "TRACK_CHANGE" | "CREW_CHIEF_CHANGE" = "DRIVER_TEAM_CHANGE";
    let title: string;
    let change: LineupChange;
    let effects: string | null = null;
    if (m.move === "TEAM_MAKE_SWITCH") {
      const teamId = need(m.teamId, "the team");
      const toManufacturerId = need(m.manufacturerId ?? null, "the make it switches to");
      const [team, make] = [await teamName(teamId), (await tx.manufacturer.findUniqueOrThrow({ where: { id: toManufacturerId }, select: { name: true } })).name];
      // The make it runs now: most of its entries in the season before.
      const last = await tx.raceEntry.groupBy({ by: ["manufacturerId"], where: { teamId, manufacturerId: { not: null }, race: { season: { year: s - 1, series: { isPremier: true } } } }, _count: { _all: true }, orderBy: { _count: { manufacturerId: "desc" } }, take: 1 });
      kind = "MANUFACTURER_CHANGE";
      title = `${team} switches to ${make} for ${s}`;
      change = { lineup: "TEAM_MAKE_SWITCH", season: s, teamId, fromManufacturerId: last[0]?.manufacturerId ?? null, toManufacturerId };
    } else if (m.move === "CREW_CHIEF_MOVE") {
      const personId = need(m.crewChiefId ?? null, "the crew chief");
      const name = await person(personId);
      const from = (await universeJobs(tx, [personId])).find((r) => r.startYear < s && (r.endYear == null || r.endYear >= s));
      const toTeamId = m.teamId;
      if (!from && !toTeamId) throw new DomainError(`${name} has no team going into ${s}: choose the team he joins.`);
      const to = toTeamId ? await teamName(toTeamId) : null;
      kind = "CREW_CHIEF_CHANGE";
      title = from && to ? `${name} moves from ${from.team.name} to ${to} for ${s}` : to ? `${name} joins ${to} for ${s}` : `${name} leaves ${from!.team.name} after ${s - 1}`;
      change = { lineup: "CREW_CHIEF_MOVE", season: s, personId, fromTeamId: from?.teamId ?? null, toTeamId: toTeamId ?? null };
    } else if (m.move === "RULE_MAKE_LIMIT") {
      const manufacturerId = need(m.manufacturerId ?? null, "the manufacturer");
      const make = (await tx.manufacturer.findUniqueOrThrow({ where: { id: manufacturerId }, select: { name: true } })).name;
      kind = "RULE_CHANGE";
      title = `Engine rules limit ${make} for ${s}`;
      change = { lineup: "RULE_MAKE_LIMIT", season: s, manufacturerId };
    } else if (m.move === "RULE_PARITY") {
      kind = "RULE_CHANGE";
      title = `New rules to close the gap between the cars from ${s}`;
      change = { lineup: "RULE_PARITY", season: s };
    } else if (m.move === "RULE_POINTS") {
      const pointsSystemId = need(m.pointsSystemId ?? null, "the points system");
      const ps = (await tx.pointsSystem.findUniqueOrThrow({ where: { id: pointsSystemId }, select: { name: true } })).name;
      kind = "RULE_CHANGE";
      title = `${ps} from ${s}`;
      change = { lineup: "RULE_POINTS", season: s, pointsSystemId };
    } else if (m.move === "TRACK_JOIN" || m.move === "TRACK_LEAVE") {
      const trackId = need(m.trackId ?? null, "the track");
      const track = await tx.track.findUniqueOrThrow({ where: { id: trackId }, select: { name: true } });
      kind = "TRACK_CHANGE";
      if (m.move === "TRACK_LEAVE") {
        title = `${track.name} is not on the ${s} schedule`;
        change = { lineup: "TRACK_LEAVE", season: s, trackId };
      } else {
        const date = need(m.raceDate ?? null, "the race date (YYYY-MM-DD)");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !date.startsWith(String(s))) throw new DomainError(`Give a date in ${s} (YYYY-MM-DD).`);
        title = `${track.name} joins the ${s} schedule`;
        change = { lineup: "TRACK_JOIN", season: s, trackId, date, laps: m.laps ?? null, name: m.raceName?.trim() || `${track.name} race` };
      }
    } else if (m.move === "MAKE_ENTER" || m.move === "MAKE_WITHDRAW") {
      const manufacturerId = need(m.manufacturerId ?? null, "the manufacturer");
      const make = (await tx.manufacturer.findUniqueOrThrow({ where: { id: manufacturerId }, select: { name: true } })).name;
      kind = "MANUFACTURER_CHANGE";
      if (m.move === "MAKE_ENTER") {
        title = m.teamId ? `${make} enters with ${await teamName(m.teamId)} for ${s}` : `${make} starts a factory program for ${s}`;
        change = { lineup: "MAKE_ENTER", season: s, manufacturerId, teamId: m.teamId };
      } else {
        title = `${make} withdraws its factory support after ${s - 1}`;
        change = { lineup: "MAKE_WITHDRAW", season: s, manufacturerId };
      }
    } else if (m.move === "SPONSOR_JOIN" || m.move === "SPONSOR_LEAVE") {
      const teamId = need(m.teamId, "the team");
      const sponsorId = need(m.sponsorId ?? null, "the sponsor");
      const sp = await tx.sponsor.findUniqueOrThrow({ where: { id: sponsorId }, select: { name: true } });
      kind = "SPONSORSHIP";
      title = m.move === "SPONSOR_JOIN" ? `${sp.name} sponsors ${await teamName(teamId)} from ${s}` : `${sp.name} leaves ${await teamName(teamId)} after ${s - 1}`;
      change = { lineup: m.move, season: s, teamId, sponsorId };
    } else if (m.move === "SELL") {
      const teamId = need(m.teamId, "the team");
      const buyerId = need(m.driverId, "the buyer (in the Driver field)");
      kind = "TEAM_SALE";
      title = `${await person(buyerId)} buys ${await teamName(teamId)} for ${s}`;
      change = { lineup: "SELL", season: s, teamId, buyerId };
    } else if (m.move === "CLOSE") {
      const teamId = need(m.teamId, "the team");
      kind = "TEAM_CLOSURE";
      title = `${await teamName(teamId)} closes after the ${s - 1} season`;
      change = { lineup: "CLOSE", season: s, teamId };
    } else if (m.move === "WITHDRAW_TEAM") {
      const teamId = need(m.teamId, "the team");
      kind = "TEAM_CLOSURE";
      title = `${await teamName(teamId)} ${m.carNumber ? `drops its No. ${m.carNumber} car` : "does not run"} in ${s}`;
      change = { lineup: "WITHDRAW_TEAM", season: s, teamId, carNumber: m.carNumber };
    } else {
      const driverId = need(m.driverId, "the driver");
      const name = await person(driverId);
      if (m.move === "SWAP") {
        const otherDriverId = need(m.otherDriverId, "the driver to trade rides with");
        title = `${name} and ${await person(otherDriverId)} trade rides for ${s}`;
        change = { lineup: "SWAP", season: s, driverId, otherDriverId };
      } else if (m.move === "SEAT") {
        const teamId = need(m.teamId, "the team");
        title = `${name} drives ${m.carNumber ? `the No. ${m.carNumber} ` : ""}for ${await teamName(teamId)} in ${s}`;
        change = { lineup: "SEAT", season: s, driverId, teamId, carNumber: m.carNumber };
      } else if (m.move === "ADD") {
        kind = "TEAM_ENTRY";
        title = `${name} joins the ${s} field`;
        const last = await tx.raceEntry.findFirst({ where: { driverId, manufacturerId: { not: null } }, orderBy: { race: { date: "desc" } }, select: { manufacturerId: true } });
        change = { lineup: "ADD", season: s, driverId, teamId: m.teamId, carNumber: m.carNumber, manufacturerId: last?.manufacturerId ?? null, races: null };
      } else if (m.move === "RACES") {
        const races = need(m.races ?? null, "how many races (in the Races field)");
        const { open, done } = await pointsEntries(tx, s, driverId);
        const most = open.length + done;
        const now = done + open.filter((r) => r.mine.length).length;
        if (!open.length) throw new DomainError(`${s} has no points races still to be run.`);
        if (races > most) throw new DomainError(`${name} can run at most ${most} points races in ${s}.`, { races: [`At most ${most}`] });
        if (races < done) throw new DomainError(`${name} has already run ${done} races in ${s}.`, { races: [`At least ${done}`] });
        if (races === now) throw new DomainError(`${name} is already entered in ${now} points ${now === 1 ? "race" : "races"} in ${s}.`, { races: ["No change"] });
        kind = "TEAM_ENTRY";
        title = `${name} runs ${races} ${races === 1 ? "race" : "races"} in ${s}`;
        effects = `Points races entered: ${now} now, ${races} once approved.`;
        change = { lineup: "RACES", season: s, driverId, races, teamId: m.teamId, carNumber: m.carNumber };
      } else if (m.move === "RETIRE") {
        kind = "DRIVER_RETIREMENT";
        title = `${name} retires after the ${s - 1} season`;
        change = { lineup: "RETIRE", season: s, driverId };
      } else {
        kind = "DRIVER_RETIREMENT";
        title = `${name} does not race in ${s}`;
        change = { lineup: "SIT_OUT", season: s, driverId };
      }
    }
    const row = await tx.consequenceProposal.create({
      data: {
        kind, title, whatHappened: m.reason, rationale: "Written by an administrator.", immediateEffects: effects, seasonYear: s, affectedYears: [s],
        personId: ["WITHDRAW_TEAM", "CLOSE", "SPONSOR_JOIN", "SPONSOR_LEAVE", "MAKE_ENTER", "MAKE_WITHDRAW", "RULE_MAKE_LIMIT", "RULE_PARITY", "RULE_POINTS", "TRACK_JOIN", "TRACK_LEAVE", "TEAM_MAKE_SWITCH"].includes(m.move) ? null : m.move === "CREW_CHIEF_MOVE" ? (m.crewChiefId ?? null) : m.driverId, person2Id: m.move === "SWAP" ? m.otherDriverId : null, teamId: m.teamId, payload: { ...change },
      },
    });
    await log.created("ConsequenceProposal", row);
    return row;
  });
}

/**
 * Put back in their races the entries of a season that are still withdrawn for
 * a driver who died or retired although another driver now drives the car.
 * Races with published results get the driver back without a result: simulate
 * the season again and approve it to give them one.
 */
export async function restoreWithdrawnEntries(actor: Actor, year: number): Promise<number> {
  const rows = await wronglyWithdrawn(db, year);
  if (!rows.length) return 0;
  if (rows.some((e) => e.race.season.isLocked)) throw new DomainError(`The ${year} season is locked. Unlock it (with a reason) first.`);
  const names = [...new Set(rows.map((e) => `${e.driver!.firstName} ${e.driver!.lastName}`))];
  await audited(actor, `Put ${names.join(", ")} back in ${rows.length} ${year} ${rows.length === 1 ? "entry" : "entries"} withdrawn for an earlier driver`, async (tx, log) => {
    for (const e of rows) {
      const before = await tx.raceEntry.findUniqueOrThrow({ where: { id: e.id } });
      const data = rejoinData(before);
      if (!data) continue;
      const after = await tx.raceEntry.update({ where: { id: e.id }, data: { ...data, canonStatus: before.canonStatus === "INVENTED" ? "INVENTED" : "ALTERED" } });
      await log.updated("RaceEntry", before, after);
    }
  });
  return rows.length;
}
