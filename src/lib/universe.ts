import { cache } from "react";
import { db } from "@/lib/db";

/** The fallback clock if settings have never been saved: February 1, 1992. */
export const DEFAULT_UNIVERSE_DATE = new Date(Date.UTC(1992, 1, 1));
/** The first season of the archive. The last is the universe's last completed year. */
export const ARCHIVE_FIRST_YEAR = 1948;

export interface Universe {
  /** "Today" inside the universe. */
  currentDate: Date;
  /** The calendar year of `currentDate` (the season in progress or upcoming). */
  currentYear: number;
  /** Seasons up to and including this year are history. */
  lastCompletedYear: number;
  siteTitle: string;
  tagline: string | null;
}

export function universeFromDate(currentDate: Date, siteTitle = "NASCAR Rewritten", tagline: string | null = null): Universe {
  const currentYear = currentDate.getUTCFullYear();
  return { currentDate, currentYear, lastCompletedYear: currentYear - 1, siteTitle, tagline };
}

/** Read once per request. */
export const getUniverse = cache(async (): Promise<Universe> => {
  const row = await db.universeSetting.findUnique({ where: { id: 1 } });
  if (!row) return universeFromDate(DEFAULT_UNIVERSE_DATE);
  return universeFromDate(row.currentDate, row.siteTitle, row.tagline);
});

/** Is a date (or year) visible to the public under the universe clock? */
export function isVisibleDate(date: Date | null | undefined, u: Universe): boolean {
  if (!date) return true;
  return date.getTime() <= u.currentDate.getTime();
}
