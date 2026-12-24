import type { Prisma } from "@/generated/prisma/client";

/**
 * The archive covers two series, each with a record book of its own: the
 * premier (Cup) series and, from 1984, the Grand National series, where
 * drivers work their way up. Nothing here reads the database, so tests and
 * client components can use it.
 */
export const GRAND_NATIONAL_SLUG = "grand-national";
export type SeriesKind = "premier" | "grand-national";

export const seriesWhere = (kind: SeriesKind): Prisma.SeriesWhereInput => (kind === "premier" ? { isPremier: true } : { isPremier: false, slug: GRAND_NATIONAL_SLUG });

/** What a link or a label needs to know about a series. */
export interface SeriesRef {
  slug: string;
  isPremier: boolean;
  name: string;
  shortName: string | null;
}
export const SERIES_REF = { select: { slug: true, isPremier: true, name: true, shortName: true } } as const;

/** Select for a season that will be linked or named. */
export const SEASON_REF = { select: { year: true, series: SERIES_REF } } as const;

export interface SeasonRef {
  year: number;
  series: SeriesRef;
}
export interface RaceRef {
  slug: string;
  name: string;
  season: SeasonRef;
}

/** Public path prefix: the premier series sits at the root, any other series under its slug. */
export const seriesBase = (s: Pick<SeriesRef, "slug" | "isPremier">) => (s.isPremier ? "" : `/${s.slug}`);
export const kindBase = (kind: SeriesKind) => (kind === "premier" ? "" : `/${GRAND_NATIONAL_SLUG}`);
export const kindOf = (s: Pick<SeriesRef, "isPremier">): SeriesKind => (s.isPremier ? "premier" : "grand-national");

export const seasonPath = (s: { year: number; series: Pick<SeriesRef, "slug" | "isPremier"> }) => `${seriesBase(s.series)}/seasons/${s.year}`;
export const racePath = (r: { slug: string; season: { year: number; series: Pick<SeriesRef, "slug" | "isPremier"> } }) => `${seasonPath(r.season)}/races/${r.slug}`;

/** The series' everyday name where a reader could take it for the premier series; null for the premier series itself. */
export const seriesTag = (s: Pick<SeriesRef, "isPremier" | "name" | "shortName">) => (s.isPremier ? null : (s.shortName ?? s.name));
export const seasonLabel = (s: SeasonRef) => `${s.year} ${seriesTag(s.series) ? `${seriesTag(s.series)} ` : ""}season`;
export const raceLabel = (r: Omit<RaceRef, "slug">) => `${r.season.year} ${r.name}${seriesTag(r.season.series) ? ` (${seriesTag(r.season.series)})` : ""}`;

/** The part of a reference or token that names the series: "" or "grand-national/". */
export const refPrefix = (s: Pick<SeriesRef, "slug" | "isPremier">) => (s.isPremier ? "" : `${s.slug}/`);
