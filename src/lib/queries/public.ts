import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { seriesWhere, type SeriesKind } from "@/lib/series";
import type { Universe } from "@/lib/universe";
import type { Prisma } from "@/generated/prisma/client";
import { publishedDocument } from "./editorial";
import { visible } from "./visibility";

export const getSeries = cache(async (kind: SeriesKind) =>
  db.series.findFirst({
    where: seriesWhere(kind),
    include: { names: { orderBy: { startYear: "asc" } } },
  }),
);
export const getPremierSeries = () => getSeries("premier");

/** The series' name in a given year, from its name history (falls back to its current name). */
export function seriesNameIn(
  series: { name: string; names: { name: string; startYear: number; endYear: number | null }[] } | null,
  year: number,
): string | null {
  if (!series) return null;
  const hit = series.names.find((n) => n.startYear <= year && (n.endYear === null || n.endYear >= year));
  return hit?.name ?? series.name;
}

/**
 * The published document of a kind attached to an entity, respecting the
 * universe clock, with live tokens resolved (see queries/editorial.ts).
 */
export async function publishedContent(
  u: Universe,
  where: { kind: "RACE_RECAP" | "SEASON_SUMMARY" | "BIOGRAPHY" | "TEAM_HISTORY" | "TRACK_HISTORY" | "MANUFACTURER_HISTORY" } & Record<string, unknown>,
) {
  return publishedDocument(u, where as Prisma.ContentDocumentWhereInput);
}

export async function findRedirect(entityType: string, oldSlug: string) {
  return db.slugRedirect.findUnique({ where: { entityType_oldSlug: { entityType, oldSlug } } });
}
