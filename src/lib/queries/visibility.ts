import type { Prisma } from "@/generated/prisma/client";
import { seriesWhere, type SeriesKind } from "@/lib/series";
import type { Universe } from "@/lib/universe";

/**
 * The universe clock decides what the public can see. Everything public is
 * filtered through these predicates; the admin sees everything.
 */
export const visible = {
  /** Seasons of one series: the premier series unless another is asked for. */
  season: (u: Universe, kind: SeriesKind = "premier"): Prisma.SeasonWhereInput => ({ year: { lte: u.currentYear }, series: seriesWhere(kind) }),
  race: (u: Universe, kind: SeriesKind = "premier"): Prisma.RaceWhereInput => ({ season: visible.season(u, kind) }),
  person: (u: Universe): Prisma.PersonWhereInput => ({
    isPublic: true,
    OR: [{ birthDate: null }, { birthDate: { lte: u.currentDate } }],
  }),
  team: (u: Universe): Prisma.TeamWhereInput => ({ OR: [{ foundedYear: null }, { foundedYear: { lte: u.currentYear } }] }),
  track: (u: Universe): Prisma.TrackWhereInput => ({ OR: [{ openedYear: null }, { openedYear: { lte: u.currentYear } }] }),
  content: (u: Universe): Prisma.ContentDocumentWhereInput => ({
    publishedRevisionId: { not: null },
    OR: [{ inUniverseDate: null }, { inUniverseDate: { lte: u.currentDate } }],
  }),
  timeline: (u: Universe): Prisma.PersonTimelineEventWhereInput => ({
    isPublic: true,
    OR: [{ date: null }, { date: { lte: u.currentDate } }],
  }),
  /** A year-ranged history row (names, layouts) that has begun by now. */
  startedBy: (u: Universe) => ({ OR: [{ startYear: null }, { startYear: { lte: u.currentYear } }] }),
};

/** Has this race been run, as far as the universe clock is concerned? */
export function raceIsPast(date: Date | null, u: Universe): boolean {
  return date !== null && date.getTime() <= u.currentDate.getTime();
}
