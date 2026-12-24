import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { GRAND_NATIONAL_SLUG } from "@/lib/series";

export interface CrossCareer {
  driverId: string;
  firstGn: number;
  firstCup: number;
  gnStarts: number;
  gnWins: number;
}

/**
 * Drivers who have started races in both series, by which they started in
 * first. Someone who began both in one year did not work their way up, so
 * moving up takes a first Cup season later than the first one here. Read from the starts the statistics engine counted, so it follows
 * what has happened in the universe and nothing else.
 */
export const careersAcrossSeries = cache(async (take = 20): Promise<{ movedUp: CrossCareer[]; cupRegulars: CrossCareer[] }> => {
  const rows = await db.$queryRaw<(CrossCareer & { cupFirst: boolean })[]>`
    WITH starts AS (
      SELECT es."driverId", x."isPremier" AS premier, s.year, es."isWin",
             -- Undated races sort at the end of their season.
             coalesce(r.date, make_date(s.year, 12, 31)) AS day, r.sequence
      FROM "EntryStat" es JOIN "Race" r ON r.id = es."raceId" JOIN "Season" s ON s.id = es."seasonId" JOIN "Series" x ON x.id = es."seriesId"
      WHERE es."isStart" AND es."countsForStats" AND es."driverId" IS NOT NULL AND (x."isPremier" OR x.slug = ${GRAND_NATIONAL_SLUG})
    )
    SELECT "driverId",
           min(year) FILTER (WHERE NOT premier)::int AS "firstGn",
           min(year) FILTER (WHERE premier)::int AS "firstCup",
           count(*) FILTER (WHERE NOT premier)::int AS "gnStarts",
           count(*) FILTER (WHERE NOT premier AND "isWin")::int AS "gnWins",
           min(day) FILTER (WHERE premier) <= min(day) FILTER (WHERE NOT premier) AS "cupFirst"
    FROM starts GROUP BY "driverId"
    HAVING bool_or(premier) AND bool_or(NOT premier)
    ORDER BY "gnWins" DESC, "gnStarts" DESC, "driverId"`;
  return {
    movedUp: rows.filter((r) => r.firstCup > r.firstGn).sort((a, b) => a.firstCup - b.firstCup || b.gnWins - a.gnWins).slice(-take),
    cupRegulars: rows.filter((r) => r.cupFirst).slice(0, take),
  };
});
