import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import type { Universe } from "@/lib/universe";
import { visible } from "./visibility";

export const getPremierSeries = cache(async () => {
  return db.series.findFirst({
    where: { isPremier: true },
    include: { names: { orderBy: { startYear: "asc" } } },
  });
});

/** The series' name in a given year, from its name history (falls back to its current name). */
export function seriesNameIn(
  series: { name: string; names: { name: string; startYear: number; endYear: number | null }[] } | null,
  year: number,
): string | null {
  if (!series) return null;
  const hit = series.names.find((n) => n.startYear <= year && (n.endYear === null || n.endYear >= year));
  return hit?.name ?? series.name;
}

/** Published body of a document attached to an entity, respecting the universe clock. */
export async function publishedContent(
  u: Universe,
  where: { kind: "RACE_RECAP" | "SEASON_SUMMARY" | "BIOGRAPHY" | "TEAM_HISTORY" | "TRACK_HISTORY" | "MANUFACTURER_HISTORY" } & Record<
    string,
    unknown
  >,
) {
  const doc = await db.contentDocument.findFirst({
    where: { ...where, ...visible.content(u) },
    include: { publishedRevision: { select: { body: true, approvedAt: true } } },
  });
  if (!doc?.publishedRevision?.body.trim()) return null;
  return { title: doc.title, body: doc.publishedRevision.body };
}

export async function findRedirect(entityType: string, oldSlug: string) {
  return db.slugRedirect.findUnique({ where: { entityType_oldSlug: { entityType, oldSlug } } });
}
