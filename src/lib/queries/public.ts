import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import type { Universe } from "@/lib/universe";
import type { Prisma } from "@/generated/prisma/client";
import { publishedDocument } from "./editorial";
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

/** Every series with its name history, premier first. */
export const getAllSeries = cache(async () => {
  return db.series.findMany({
    orderBy: [{ isPremier: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
    include: { names: { orderBy: { startYear: "asc" } } },
  });
});

/** A series by its public slug (the premier series also answers to "cup"). */
export async function getSeriesBySlug(slug: string) {
  const all = await getAllSeries();
  return all.find((s) => s.slug === slug) ?? (slug === "cup" ? (all.find((s) => s.isPremier) ?? null) : null);
}

/** The series a public page shows: the given slug, else the premier series. */
export async function seriesFor(slug?: string) {
  return slug ? getSeriesBySlug(slug) : getPremierSeries();
}
