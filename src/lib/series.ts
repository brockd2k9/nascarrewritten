/**
 * Series identities and public paths. Pure: no database access, so it is
 * usable in client components, scripts and tests.
 *
 * The premier (Cup) series keeps its historical URLs under /seasons. Every
 * other series lives under its own slug, e.g. /grand-national/1988.
 */
export const GRAND_NATIONAL_SLUG = "grand-national";
export const GRAND_NATIONAL_NAME = "NASCAR Grand National Series";
export const GRAND_NATIONAL_FIRST_YEAR = 1987;

export interface SeriesRef {
  id: string;
  slug: string;
  name: string;
  shortName: string | null;
  isPremier: boolean;
}

/** The URL prefix of a series' seasons. */
export function seriesBase(s: Pick<SeriesRef, "slug" | "isPremier">): string {
  return s.isPremier ? "/seasons" : `/${s.slug}`;
}
export const seasonPath = (s: Pick<SeriesRef, "slug" | "isPremier">, year: number) => `${seriesBase(s)}/${year}`;
export const racePath = (s: Pick<SeriesRef, "slug" | "isPremier">, year: number, raceSlug: string) => `${seriesBase(s)}/${year}/races/${raceSlug}`;
export const standingsPath = (s: Pick<SeriesRef, "slug" | "isPremier">, year: number) => `${seriesBase(s)}/${year}/standings`;

/** A short label for attribution in tables ("Cup", "Grand National"). */
export function seriesLabel(s: Pick<SeriesRef, "shortName" | "name" | "isPremier">): string {
  if (s.shortName) return s.shortName;
  return s.isPremier ? "Cup" : s.name.replace(/^NASCAR\s+/, "").replace(/\s+Series$/, "");
}

/**
 * The series filter used by the Record Book and comparisons. "all" never
 * adds series together: it lists each series' figures side by side.
 */
export type SeriesScope = "cup" | "gn" | "all";
export function parseSeriesScope(v: string | string[] | undefined, fallback: SeriesScope = "cup"): SeriesScope {
  const x = Array.isArray(v) ? v[0] : v;
  return x === "gn" || x === "all" || x === "cup" ? x : fallback;
}
/** The series ids a scope covers, from the list of series (premier first). */
export function seriesInScope<T extends Pick<SeriesRef, "id" | "slug" | "isPremier">>(all: readonly T[], scope: SeriesScope): T[] {
  if (scope === "all") return [...all];
  if (scope === "gn") return all.filter((s) => s.slug === GRAND_NATIONAL_SLUG);
  return all.filter((s) => s.isPremier);
}

/** Saturday before a Sunday date (YYYY-MM-DD in, YYYY-MM-DD out). */
export function saturdayBefore(sunday: string): string {
  const d = new Date(`${sunday}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** The prefix of a series' derived stat-line and event keys ("" for the premier series). */
export const statKeyPrefix = (s: Pick<SeriesRef, "id" | "isPremier">) => (s.isPremier ? "" : `${s.id}|`);

/**
 * Competition ranks over one list (ties share a rank). Used for All Series,
 * where each row is still one series' figure: nothing is added together.
 */
export function rerank<T extends { value: number }>(rows: T[], lowerIsBetter: boolean): (T & { rank: number })[] {
  const sorted = [...rows].sort((a, b) => (lowerIsBetter ? a.value - b.value : b.value - a.value));
  let rank = 0;
  return sorted.map((r, i) => {
    if (i === 0 || sorted[i - 1]!.value !== r.value) rank = i + 1;
    return { ...r, rank };
  });
}

