import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { getUniverse } from "@/lib/universe";
import { RefCollector, num, standingsAfter, standingsSubject, type EntityRef } from "./stats";
import { visible } from "./visibility";

/**
 * Data for the home page feature panels and the results strip: the most
 * recent visible season that has results on file. Everything comes from the
 * archive's stored results and engine statistics; nothing is invented, and
 * unknown values stay null.
 */
export interface ShowcaseRace {
  id: string;
  href: string;
  round: number | null;
  name: string;
  date: Date | null;
  datePrecision: string;
  track: EntityRef;
  laps: number | null;
  winner: (EntityRef & { car: string | null }) | null;
  pole: EntityRef | null;
}

export interface ShowcaseStanding {
  position: number;
  subject: EntityRef;
  car: string | null;
  points: number | null;
  behind: number | null;
  wins: number;
  starts: number;
}

export interface Showcase {
  year: number;
  complete: boolean;
  races: ShowcaseRace[];
  standings: ShowcaseStanding[];
  final: boolean;
  champion: (ShowcaseStanding & { poles: number; top5: number }) | null;
}

export const loadShowcase = cache(async (): Promise<Showcase | null> => {
  const u = await getUniverse();
  const season = await db.season.findFirst({
    where: { ...visible.season(u), races: { some: { entries: { some: {} } } } },
    orderBy: { year: "desc" },
    include: {
      races: {
        orderBy: { sequence: "asc" },
        select: { id: true, slug: true, round: true, name: true, date: true, datePrecision: true, actualLaps: true, scheduledLaps: true, trackId: true },
      },
    },
  });
  if (!season) return null;

  const [stats, standings, lines] = await Promise.all([
    db.entryStat.findMany({ where: { seasonId: season.id, OR: [{ isWin: true }, { isPole: true }] }, select: { entryId: true, raceId: true, driverId: true, isWin: true, isPole: true } }),
    standingsAfter(season.id, "DRIVER"),
    db.statLine.findMany({ where: { scope: "SEASON", subjectType: "DRIVER", seasonId: season.id, starts: { gt: 0 } } }),
  ]);
  const winEntries = stats.filter((s) => s.isWin);
  const cars = await db.raceEntry.findMany({ where: { id: { in: winEntries.map((w) => w.entryId) } }, select: { id: true, carNumber: true } });
  const carOf = new Map(cars.map((c) => [c.id, c.carNumber]));

  const top = standings.rows.slice(0, 10);
  const refs = new RefCollector();
  for (const r of season.races) refs.add("TRACK", r.trackId);
  for (const s of stats) refs.add("DRIVER", s.driverId);
  for (const r of top) {
    const s = standingsSubject(r);
    refs.add(s.type, s.id);
  }
  const ref = await refs.resolve();

  // The number each top driver carried most often this season (from the entries).
  const topDrivers = top.map((r) => r.driverId).filter((x): x is string => !!x);
  const entries = await db.raceEntry.findMany({ where: { race: { seasonId: season.id }, driverId: { in: topDrivers } }, select: { driverId: true, carNumber: true } });
  const usual = new Map<string, string | null>();
  for (const d of topDrivers) {
    const counts = new Map<string, number>();
    for (const e of entries) if (e.driverId === d && e.carNumber) counts.set(e.carNumber, (counts.get(e.carNumber) ?? 0) + 1);
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    // Only a clear single number; a tie means it is not shown.
    usual.set(d, best.length && (best.length === 1 || best[0]![1] > best[1]![1]) ? best[0]![0] : null);
  }
  const lineOf = new Map(lines.map((l) => [l.subjectId, l]));

  const races: ShowcaseRace[] = season.races.map((r) => {
    const w = winEntries.find((s) => s.raceId === r.id);
    const p = stats.find((s) => s.raceId === r.id && s.isPole);
    return {
      id: r.id,
      href: `/seasons/${season.year}/races/${r.slug}`,
      round: r.round,
      name: r.name,
      date: r.date,
      datePrecision: r.datePrecision,
      track: ref("TRACK", r.trackId),
      laps: r.actualLaps ?? r.scheduledLaps,
      winner: w ? { ...ref("DRIVER", w.driverId), car: carOf.get(w.entryId) ?? null } : null,
      pole: p ? ref("DRIVER", p.driverId) : null,
    };
  });

  const rows: ShowcaseStanding[] = top.map((r) => {
    const s = standingsSubject(r);
    return {
      position: r.position,
      subject: ref(s.type, s.id),
      car: r.driverId ? (usual.get(r.driverId) ?? null) : r.carNumber,
      points: num(r.points),
      behind: num(r.behind),
      wins: r.wins,
      starts: r.starts,
    };
  });

  const final = season.status === "COMPLETE" && !!standings.rounds.at(-1)?.isFinal;
  const champRows = final ? top.filter((r) => r.position === 1) : [];
  // One champion only; a tie for first is not presented as a single title.
  const champRow = champRows.length === 1 ? champRows[0]! : null;
  const champLine = champRow?.driverId ? lineOf.get(champRow.driverId) : undefined;
  const champion =
    champRow && champLine
      ? {
          ...rows[top.indexOf(champRow)]!,
          poles: champLine.poles,
          top5: champLine.top5,
        }
      : null;

  return { year: season.year, complete: season.status === "COMPLETE", races, standings: rows, final, champion };
});
