import "server-only";
import type { Db, Tx } from "@/lib/db";
import { displayName } from "@/lib/format";
import { universeOf } from "@/editorial/analyze";
import { isStart } from "@/stats/race";
import type { EntryInput } from "@/stats/types";
import type { World } from "./continuity";

type Client = Db | Tx;

/**
 * Await Prisma queries one after another. Prisma queries are lazy, so this
 * keeps a transaction to one query at a time (Promise.all would interleave).
 */
async function inSequence<T extends readonly unknown[]>(qs: T): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
  const out: unknown[] = [];
  for (const q of qs) out.push(await q);
  return out as { -readonly [K in keyof T]: Awaited<T[K]> };
}

/**
 * Load the premier-series archive into the shape the continuity checker
 * reads. Read-only. Other series are outside the archive's scope.
 */
export async function loadWorld(client: Client): Promise<World> {
  const u = await universeOf(client);
  const series = await client.series.findFirst({ where: { isPremier: true }, orderBy: { sortOrder: "asc" }, select: { id: true } });
  const seasonWhere = { seriesId: series?.id ?? "-" };
  const [people, teams, tracks, layouts, makes, models, seasons, races, finals, plans, divergences, content, systems] = await inSequence([
    client.person.findMany({
      select: {
        id: true,
        firstName: true,
        lastName: true,
        suffix: true,
        birthDate: true,
        birthDatePrecision: true,
        deathDate: true,
        deathDatePrecision: true,
        debutYear: true,
        timeline: { where: { type: { in: ["RETIREMENT", "COMEBACK"] } }, select: { type: true, date: true } },
      },
    }),
    client.team.findMany({ select: { id: true, name: true, foundedYear: true, closedYear: true, ownerships: { select: { personId: true, startDate: true, endDate: true } } } }),
    client.track.findMany({ select: { id: true, name: true, openedYear: true, closedYear: true } }),
    client.trackLayout.findMany({ select: { id: true, trackId: true, name: true, validFrom: true, validTo: true } }),
    client.manufacturer.findMany({ select: { id: true, name: true, firstYear: true, lastYear: true } }),
    client.carModel.findMany({ select: { id: true, manufacturerId: true, name: true, firstYear: true, lastYear: true } }),
    client.season.findMany({ where: seasonWhere, select: { id: true, year: true, driverPointsSystemId: true, scheduledRaceCount: true, canonStatus: true } }),
    client.race.findMany({
      where: { season: seasonWhere },
      select: {
        id: true,
        name: true,
        sequence: true,
        date: true,
        datePrecision: true,
        status: true,
        resultsState: true,
        countsForPoints: true,
        trackId: true,
        layoutId: true,
        poleEntryId: true,
        poleNotAwarded: true,
        season: { select: { year: true } },
        entries: {
          select: {
            driverId: true,
            teamId: true,
            manufacturerId: true,
            carModelId: true,
            entryOutcome: true,
            startPosition: true,
            finishPosition: true,
            qualifyingPosition: true,
          },
        },
      },
    }),
    client.standingsRow.findMany({ where: { isFinal: true, championship: "DRIVER", driverId: { not: null } }, select: { seasonId: true, position: true, driverId: true } }),
    client.seasonPlan.findMany({ select: { id: true, year: true, status: true, plannedRaceCount: true, pointsSystemId: true, standings: { select: { position: true, personId: true } } } }),
    client.divergenceNote.findMany({ select: { id: true, title: true, year: true, affectedYears: true, decision: true } }),
    client.contentDocument.findMany({
      where: { publishedRevisionId: { not: null }, needsReview: true },
      select: { id: true, title: true, season: { select: { year: true } }, race: { select: { season: { select: { year: true } } } } },
    }),
    client.pointsSystem.findMany({ select: { id: true, name: true } }),
  ] as const);
  const seasonYear = new Map(seasons.map((s) => [s.id, s.year]));
  const yr = (d: Date | null) => (d ? d.getUTCFullYear() : null);

  return {
    cutoff: u.currentDate,
    people: people.map((p) => ({
      id: p.id,
      name: displayName(p),
      birthDate: p.birthDate,
      birthYearOnly: p.birthDatePrecision !== "DAY",
      deathDate: p.deathDate,
      deathYearOnly: p.deathDatePrecision !== "DAY",
      debutYear: p.debutYear,
      retirementYears: p.timeline.filter((t) => t.type === "RETIREMENT" && t.date).map((t) => t.date!.getUTCFullYear()),
      comebackYears: p.timeline.filter((t) => t.type === "COMEBACK" && t.date).map((t) => t.date!.getUTCFullYear()),
    })),
    teams: teams.map((t) => ({ ...t, ownerships: t.ownerships.map((o) => ({ personId: o.personId, startYear: yr(o.startDate), endYear: yr(o.endDate) })) })),
    tracks,
    layouts,
    makes,
    models,
    seasons,
    races: races.map((r) => ({
      id: r.id,
      year: r.season.year,
      name: r.name,
      sequence: r.sequence,
      date: r.date,
      datePrecision: r.date ? r.datePrecision : "UNKNOWN",
      status: r.status,
      resultsState: r.resultsState,
      countsForPoints: r.countsForPoints,
      trackId: r.trackId,
      layoutId: r.layoutId,
      hasQualifying: !!r.poleEntryId || r.poleNotAwarded || r.entries.some((e) => e.qualifyingPosition != null),
    })),
    entries: races.flatMap((r) =>
      r.entries.map((e) => ({
        raceId: r.id,
        driverId: e.driverId,
        teamId: e.teamId,
        manufacturerId: e.manufacturerId,
        carModelId: e.carModelId,
        isStart: isStart({ outcome: e.entryOutcome, startPosition: e.startPosition, finishPosition: e.finishPosition } as EntryInput),
      })),
    ),
    finals: finals.flatMap((f) => (seasonYear.has(f.seasonId) ? [{ year: seasonYear.get(f.seasonId)!, position: f.position, driverId: f.driverId! }] : [])),
    plans,
    divergences,
    content: content.map((c) => ({ id: c.id, title: c.title, year: c.season?.year ?? c.race?.season.year ?? null, needsReview: true })),
    pointsSystemNames: new Map(systems.map((s) => [s.id, s.name])),
  };
}
