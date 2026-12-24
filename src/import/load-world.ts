import "server-only";
import type { Tx } from "@/lib/db";
import { db } from "@/lib/db";
import { DEFAULT_UNIVERSE_DATE } from "@/lib/universe";
import { RACE_COMPARE_FIELDS, type World } from "./world";

type Client = typeof db | Tx;

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Snapshot of the archive for matching and comparison. Read-only. */
export async function loadWorld(client: Client = db, opts: { seasonYears?: number[] } = {}): Promise<World> {
  // Sequential: inside a transaction every query shares one connection.
  const universe = await client.universeSetting.findUnique({ where: { id: 1 } });
  const series = await client.series.findFirst({ where: { isPremier: true }, orderBy: { sortOrder: "asc" } });
  const people = await client.person.findMany({ include: { aliases: true } });
  const teams = await client.team.findMany({ include: { names: true } });
  const tracks = await client.track.findMany({ include: { names: true, layouts: true } });
  const makes = await client.manufacturer.findMany({ include: { models: true } });
  // Imports are into the premier series; other series have seasons of the same years.
  const seasons = await client.season.findMany({ where: series ? { seriesId: series.id } : {} });
  const points = await client.pointsSystem.findMany({ select: { id: true, name: true, slug: true } });
  const premier = series?.id ?? null;
  const yearFilter = opts.seasonYears?.length ? { year: { in: opts.seasonYears } } : {};
  const races = await client.race.findMany({
    where: { season: { ...yearFilter, ...(premier ? { seriesId: premier } : {}) } },
    include: {
      season: { select: { year: true } },
      entries: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
      _count: { select: { cautionPeriods: true, redFlags: true, weatherDelays: true } },
    },
  });
  const currentDate = universe?.currentDate ?? DEFAULT_UNIVERSE_DATE;
  return {
    currentYear: currentDate.getUTCFullYear(),
    currentDate: iso(currentDate)!,
    premierSeriesId: premier,
    people: people.map((p) => ({
      id: p.id,
      slug: p.slug,
      firstName: p.firstName,
      middleName: p.middleName,
      lastName: p.lastName,
      suffix: p.suffix,
      nickname: p.nickname,
      birthYear: p.birthDate && p.birthDatePrecision !== "UNKNOWN" ? p.birthDate.getUTCFullYear() : null,
      aliases: p.aliases.map((a) => a.alias),
    })),
    teams: teams.map((t) => ({ id: t.id, slug: t.slug, name: t.name, names: t.names.map((n) => ({ name: n.name, startYear: n.startYear, endYear: n.endYear })), city: t.baseLocation, fromYear: t.foundedYear, toYear: t.closedYear })),
    tracks: tracks.map((t) => ({
      id: t.id,
      slug: t.slug,
      name: t.name,
      city: t.city,
      fromYear: t.openedYear,
      toYear: t.closedYear,
      names: t.names.map((n) => ({ name: n.name, startYear: n.startYear, endYear: n.endYear })),
      layouts: t.layouts.map((l) => ({ id: l.id, trackId: l.trackId, name: l.name, lengthMiles: num(l.lengthMiles), validFrom: l.validFrom, validTo: l.validTo })),
    })),
    makes: makes.map((m) => ({ id: m.id, slug: m.slug, name: m.name, models: m.models.map((x) => ({ id: x.id, name: x.name, firstYear: x.firstYear, lastYear: x.lastYear })) })),
    seasons: seasons
      .filter((s) => !premier || s.seriesId === premier)
      .map((s) => ({ id: s.id, year: s.year, status: s.status, isLocked: s.isLocked, scheduledRaceCount: s.scheduledRaceCount, driverPointsSystemId: s.driverPointsSystemId, ownerPointsSystemId: s.ownerPointsSystemId, notes: s.notes })),
    pointsSystems: points,
    races: races.map((r) => {
      const fields: Record<string, string | number | boolean | null> = {};
      const row = r as unknown as Record<string, unknown>;
      for (const f of RACE_COMPARE_FIELDS) {
        const v = f === "date" ? iso(r.date) : row[f];
        fields[f] = v === null || v === undefined ? null : typeof v === "object" ? Number(v) : (v as string | number | boolean);
      }
      return {
        id: r.id,
        seasonId: r.seasonId,
        year: r.season.year,
        round: r.round,
        sequence: r.sequence,
        name: r.name,
        slug: r.slug,
        date: iso(r.date),
        trackId: r.trackId,
        layoutId: r.layoutId,
        status: r.status,
        resultsState: r.resultsState,
        fields,
        entries: r.entries.map((e) => ({
          id: e.id,
          driverId: e.driverId,
          recordedDriverName: e.recordedDriverName,
          carNumber: e.carNumber,
          teamId: e.teamId,
          manufacturerId: e.manufacturerId,
          carModelId: e.carModelId,
          finishPosition: e.finishPosition,
          startPosition: e.startPosition,
          qualifyingPosition: e.qualifyingPosition,
          qualifyingSpeedMph: num(e.qualifyingSpeedMph),
          lapsCompleted: e.lapsCompleted,
          lapsLed: e.lapsLed,
          entryOutcome: e.entryOutcome,
          finishStatusText: e.finishStatusText,
          prizeMoney: num(e.prizeMoney),
        })),
        cautionCount: r._count.cautionPeriods,
        redFlagCount: r._count.redFlags,
        delayCount: r._count.weatherDelays,
      };
    }),
  };
}
