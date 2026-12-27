import { db } from "@/lib/db";
import { racePath, type SeriesRef } from "@/lib/series";
import type { Universe } from "@/lib/universe";
import type { CompareRow, SeasonFinish } from "@/stats/compare";

/**
 * A driver's counted races (the engine's EntryStat rows: published official
 * results only) in every series, with what the comparison needs. Races the
 * universe clock has not reached are left out.
 */
export async function compareRows(u: Universe, personId: string, series: SeriesRef[]): Promise<CompareRow[]> {
  const byId = new Map(series.map((s) => [s.id, s]));
  const stats = await db.entryStat.findMany({ where: { driverId: personId, countsForStats: true } });
  if (!stats.length) return [];
  const [entries, races, teams, makes] = await Promise.all([
    db.raceEntry.findMany({ where: { id: { in: stats.map((s) => s.entryId) } }, select: { id: true, startPosition: true, finishPosition: true, lapsLed: true } }),
    db.race.findMany({
      where: { id: { in: [...new Set(stats.map((s) => s.raceId))] }, season: { year: { lte: u.currentYear } }, OR: [{ date: null }, { date: { lte: u.currentDate } }] },
      select: { id: true, slug: true, name: true, date: true, season: { select: { year: true, seriesId: true } }, track: { select: { id: true, name: true } } },
    }),
    db.team.findMany({ where: { id: { in: stats.map((s) => s.teamId).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
    db.manufacturer.findMany({ where: { id: { in: stats.map((s) => s.manufacturerId).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
  ]);
  const entry = new Map(entries.map((e) => [e.id, e]));
  const race = new Map(races.map((r) => [r.id, r]));
  const team = new Map(teams.map((t) => [t.id, t.name]));
  const make = new Map(makes.map((m) => [m.id, m.name]));
  return stats.flatMap((s) => {
    const r = race.get(s.raceId);
    const ser = r && byId.get(r.season.seriesId);
    if (!r || !ser) return [];
    const e = entry.get(s.entryId);
    return [{
      raceId: r.id, raceName: r.name, raceHref: racePath(ser, r.season.year, r.slug), date: r.date?.toISOString().slice(0, 10) ?? null,
      year: r.season.year, seriesId: ser.id, trackId: r.track.id, trackName: r.track.name,
      teamId: s.teamId, teamName: s.teamId ? (team.get(s.teamId) ?? null) : null,
      manufacturerId: s.manufacturerId, manufacturerName: s.manufacturerId ? (make.get(s.manufacturerId) ?? null) : null,
      isStart: s.isStart, isWin: s.isWin, isPole: s.isPole, isTop5: s.isTop5, isTop10: s.isTop10, isDnf: s.isDnf, isDq: s.isDq,
      startPosition: e?.startPosition ?? null, finishPosition: e?.finishPosition ?? null, lapsLed: e?.lapsLed ?? null,
    }];
  });
}

/** A driver's championship finishes from the engine's season lines. */
export async function seasonFinishes(u: Universe, personId: string): Promise<SeasonFinish[]> {
  const lines = await db.statLine.findMany({ where: { scope: "SEASON", subjectType: "DRIVER", subjectId: personId, trackId: null }, select: { seasonId: true, seriesId: true, finalPosition: true, points: true } });
  const seasons = new Map(
    (await db.season.findMany({ where: { id: { in: lines.map((l) => l.seasonId!).filter(Boolean) }, year: { lte: u.currentYear } }, select: { id: true, year: true, status: true } })).map((s) => [s.id, s]),
  );
  return lines.flatMap((l) => {
    const s = seasons.get(l.seasonId!);
    if (!s) return [];
    const complete = s.status === "COMPLETE";
    return [{ year: s.year, seriesId: l.seriesId, finalPosition: l.finalPosition, points: l.points == null ? null : Number(l.points), champion: complete && l.finalPosition === 1, complete }];
  });
}

/** Drivers with at least one counted race, for the pickers. */
export async function comparableDrivers(u: Universe) {
  const ids = (await db.entryStat.findMany({ where: { countsForStats: true, isStart: true, driverId: { not: null } }, distinct: ["driverId"], select: { driverId: true } })).map((r) => r.driverId!);
  return db.person.findMany({
    where: { id: { in: ids }, isPublic: true, OR: [{ birthDate: null }, { birthDate: { lte: u.currentDate } }] },
    select: { id: true, slug: true, firstName: true, lastName: true, suffix: true, nickname: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
}
