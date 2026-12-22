import "server-only";
import type { Tx } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import type { ChangeLog } from "./audit";

/**
 * Rule changes and tracks joining or leaving a season's schedule in this
 * universe (approved proposals; the owner's request, 2026-12-22).
 */

async function premierSeason(tx: Tx, year: number) {
  const season = await tx.season.findFirst({ where: { year, series: { isPremier: true } } });
  if (!season) throw new DomainError(`There is no ${year} season in the archive.`);
  return season;
}

/** A season whose schedule may still change: not locked, and no race with published results. */
async function openSeason(tx: Tx, year: number) {
  const season = await premierSeason(tx, year);
  if (season.isLocked) throw new DomainError(`The ${year} season is locked. Unlock it (with a reason) first.`);
  if (await tx.race.findFirst({ where: { seasonId: season.id, resultsState: "PUBLISHED" }, select: { id: true } })) {
    throw new DomainError(`The ${year} season has races with results; its schedule is decided before it starts.`);
  }
  return season;
}

export async function addMakeLimit(tx: Tx, log: ChangeLog, manufacturerId: string, season: number, proposalId: string | null) {
  const make = await tx.manufacturer.findUnique({ where: { id: manufacturerId }, select: { name: true } });
  if (!make) throw new DomainError("That manufacturer is no longer in the register.");
  if (await tx.ruleChange.findFirst({ where: { kind: "MAKE_LIMIT", manufacturerId, year: season } })) throw new DomainError(`${make.name} is already limited in ${season}.`);
  const row = await tx.ruleChange.create({ data: { kind: "MAKE_LIMIT", year: season, endYear: season, manufacturerId, title: `Engine rules limit ${make.name} for ${season}`, proposalId } });
  await log.created("RuleChange", row);
}

export async function addParityRule(tx: Tx, log: ChangeLog, season: number, proposalId: string | null) {
  if (await tx.ruleChange.findFirst({ where: { kind: "PARITY", year: season } })) throw new DomainError(`Parity rules for ${season} are already approved.`);
  const row = await tx.ruleChange.create({ data: { kind: "PARITY", year: season, title: `New rules to close the gap between the cars from ${season}`, proposalId } });
  await log.created("RuleChange", row);
}

/** A new points system from `season` on: every season from it whose results are not published yet. */
export async function changePointsSystem(tx: Tx, log: ChangeLog, pointsSystemId: string, season: number, proposalId: string | null) {
  const ps = await tx.pointsSystem.findUnique({ where: { id: pointsSystemId }, select: { name: true } });
  if (!ps) throw new DomainError("That points system no longer exists.");
  const seasons = await tx.season.findMany({ where: { year: { gte: season }, series: { isPremier: true }, isLocked: false, races: { none: { resultsState: "PUBLISHED" } } } });
  if (!seasons.some((s) => s.year === season)) throw new DomainError(`The ${season} season is not open for a points change (missing, locked, or with results).`);
  for (const s of seasons) {
    const after = await tx.season.update({ where: { id: s.id }, data: { driverPointsSystemId: pointsSystemId, ownerPointsSystemId: pointsSystemId } });
    await log.updated("Season", s, after);
  }
  const row = await tx.ruleChange.create({ data: { kind: "POINTS_SYSTEM", year: season, pointsSystemId, title: `${ps.name} from ${season}`, proposalId } });
  await log.created("RuleChange", row);
}

/** Number the season's races again by date: sequence for all, rounds for the points races. */
async function renumber(tx: Tx, log: ChangeLog, seasonId: string) {
  const races = await tx.race.findMany({ where: { seasonId }, orderBy: [{ date: "asc" }, { sequence: "asc" }] });
  const live = races.filter((r) => r.status !== "CANCELLED");
  const cancelled = races.filter((r) => r.status === "CANCELLED");
  // Rounds are unique in a season (and a points race needs one): park them on numbers no race uses first.
  for (const [i, r] of races.entries()) if (r.round != null) await tx.race.update({ where: { id: r.id }, data: { round: 100000 + i } });
  let round = 0;
  const ordered = [...live, ...cancelled];
  for (const [i, r] of ordered.entries()) {
    const next = { sequence: i + 1, round: r.status !== "CANCELLED" && r.countsForPoints && r.type === "POINTS" ? ++round : null };
    const after = await tx.race.update({ where: { id: r.id }, data: next });
    if (after.sequence !== r.sequence || after.round !== r.round) await log.updated("Race", r, after);
  }
  const season = await tx.season.findUniqueOrThrow({ where: { id: seasonId } });
  if (season.scheduledRaceCount != null && season.scheduledRaceCount !== round) {
    const after = await tx.season.update({ where: { id: seasonId }, data: { scheduledRaceCount: round } });
    await log.updated("Season", season, after);
  }
}

/** A track's races leave the season's schedule (cancelled: not held in this universe). */
export async function trackLeaves(tx: Tx, log: ChangeLog, trackId: string, year: number, proposalId: string | null) {
  const season = await openSeason(tx, year);
  const track = await tx.track.findUniqueOrThrow({ where: { id: trackId }, select: { name: true } });
  const races = await tx.race.findMany({ where: { seasonId: season.id, trackId, status: { not: "CANCELLED" } } });
  if (!races.length) throw new DomainError(`${track.name} has no races on the ${year} schedule.`);
  for (const r of races) {
    const note = `Not held in this universe: ${track.name} left the ${year} schedule.`;
    const after = await tx.race.update({ where: { id: r.id }, data: { status: "CANCELLED", countsForPoints: false, canonStatus: "ALTERED", notes: r.notes ? `${r.notes}\n${note}` : note } });
    await log.updated("Race", r, after);
  }
  await renumber(tx, log, season.id);
  const row = await tx.scheduleChange.create({ data: { year, move: "LEAVE", trackId, raceIds: races.map((r) => r.id), proposalId } });
  await log.created("ScheduleChange", row);
}

/** A track joins the season's schedule with a race on `date`, entered with the field of the race before it. */
export async function trackJoins(tx: Tx, log: ChangeLog, c: { trackId: string; season: number; date: string; laps: number | null; name: string }, proposalId: string | null) {
  const season = await openSeason(tx, c.season);
  const track = await tx.track.findUniqueOrThrow({ where: { id: c.trackId }, include: { layouts: true } });
  if (track.openedYear != null && track.openedYear > c.season) throw new DomainError(`${track.name} opened in ${track.openedYear}, after ${c.season}.`);
  if (track.closedYear != null && track.closedYear < c.season) throw new DomainError(`${track.name} closed in ${track.closedYear}.`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date) || !c.date.startsWith(String(c.season))) throw new DomainError(`Give a date in ${c.season} (YYYY-MM-DD).`);
  const layout = track.layouts.filter((l) => (l.validFrom == null || l.validFrom <= c.season) && (l.validTo == null || l.validTo >= c.season)).sort((a, b) => (b.validFrom ?? 0) - (a.validFrom ?? 0))[0] ?? null;
  const date = new Date(`${c.date}T00:00:00Z`);
  const base = `${c.name}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "race";
  let slug = base;
  for (let i = 2; await tx.race.findFirst({ where: { seasonId: season.id, slug }, select: { id: true } }); i++) slug = `${base}-${i}`;
  const last = await tx.race.aggregate({ where: { seasonId: season.id }, _max: { sequence: true } });
  const race = await tx.race.create({
    data: {
      seasonId: season.id,
      sequence: (last._max.sequence ?? 0) + 1,
      // A points race needs a round: a temporary one until the season is renumbered below.
      round: 99999,
      slug,
      name: c.name,
      date,
      trackId: c.trackId,
      layoutId: layout?.id ?? null,
      scheduledLaps: c.laps,
      scheduledDistanceMiles: c.laps != null && layout?.lengthMiles != null ? Number(layout.lengthMiles) * c.laps : null,
      canonStatus: "INVENTED",
      notes: `Added in this universe: ${track.name} joined the ${c.season} schedule.`,
    },
  });
  await log.created("Race", race);
  // The field: the race before it in the season (or after, if it is first).
  const around = await tx.race.findMany({ where: { seasonId: season.id, id: { not: race.id }, status: { not: "CANCELLED" }, countsForPoints: true }, orderBy: { date: "asc" }, include: { entries: { where: { entryOutcome: { not: "WITHDRAWN" } } } } });
  const source = [...around].reverse().find((r) => r.date && r.date <= date) ?? around[0];
  for (const e of source?.entries ?? []) {
    const row = await tx.raceEntry.create({
      data: { raceId: race.id, driverId: e.driverId, teamId: e.teamId, carNumber: e.carNumber, manufacturerId: e.manufacturerId, carModelId: e.carModelId, sponsor: e.sponsor, crewChiefId: e.crewChiefId, sortOrder: e.sortOrder, canonStatus: "INVENTED", notes: `Entered as for ${source!.name} (the race is new in this universe).` },
    });
    await log.created("RaceEntry", row);
  }
  await renumber(tx, log, season.id);
  const row = await tx.scheduleChange.create({ data: { year: c.season, move: "JOIN", trackId: c.trackId, raceIds: [race.id], proposalId } });
  await log.created("ScheduleChange", row);
}
