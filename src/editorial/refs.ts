import "server-only";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { GRAND_NATIONAL_SLUG, raceLabel, racePath, refPrefix, SEASON_REF, seasonLabel, seasonPath, SERIES_REF, seriesWhere, type RaceRef, type SeasonRef } from "@/lib/series";
import { DomainError } from "@/lib/validation/form";

/**
 * Record references as editors type them — the same shape tokens use:
 *   driver:slug  team:slug  track:slug  manufacturer:slug  season:1987
 *   race:1987/slug  document:slug (articles)
 * The premier series is meant unless the series comes first:
 *   season:grand-national/1987  race:grand-national/1987/slug
 * One syntax for related records, media placements, timeline events and
 * front-page slots.
 */
export type RefField = "personId" | "teamId" | "trackId" | "manufacturerId" | "seasonId" | "raceId" | "documentId";
export interface ResolvedRef {
  field: RefField;
  id: string;
  label: string;
  ref: string;
}

export const REF_KINDS = ["driver", "team", "track", "manufacturer", "season", "race"] as const;

export async function resolveRef(input: string): Promise<ResolvedRef> {
  const m = input.trim().match(/^(driver|person|team|track|manufacturer|season|race|document|article):(.+)$/i);
  if (!m) throw new DomainError(`"${input}" is not a reference. Use driver:slug, team:slug, track:slug, manufacturer:slug, season:YEAR or race:YEAR/slug.`);
  const kind = m[1]!.toLowerCase();
  const v = m[2]!.trim();
  const fail = () => {
    throw new DomainError(`Nothing in the archive matches ${kind}:${v}.`);
  };
  switch (kind) {
    case "driver":
    case "person": {
      const p = await db.person.findUnique({ where: { slug: v }, select: { id: true, firstName: true, lastName: true, suffix: true } });
      return p ? { field: "personId", id: p.id, label: displayName(p), ref: `driver:${v}` } : fail();
    }
    case "team": {
      const t = await db.team.findUnique({ where: { slug: v }, select: { id: true, name: true } });
      return t ? { field: "teamId", id: t.id, label: t.name, ref: `team:${v}` } : fail();
    }
    case "track": {
      const t = await db.track.findUnique({ where: { slug: v }, select: { id: true, name: true } });
      return t ? { field: "trackId", id: t.id, label: t.name, ref: `track:${v}` } : fail();
    }
    case "manufacturer": {
      const t = await db.manufacturer.findUnique({ where: { slug: v }, select: { id: true, name: true } });
      return t ? { field: "manufacturerId", id: t.id, label: t.name, ref: `manufacturer:${v}` } : fail();
    }
    case "season": {
      const { kind, rest } = splitSeries(v);
      const s = /^\d{4}$/.test(rest) ? await db.season.findFirst({ where: { year: Number(rest), series: seriesWhere(kind) }, select: { id: true, year: true, series: SERIES_REF } }) : null;
      return s ? { field: "seasonId", id: s.id, label: seasonLabel(s), ref: `season:${v}` } : fail();
    }
    case "race": {
      const { kind, rest } = splitSeries(v);
      const [y, slug] = rest.split("/");
      const r = y && slug && /^\d{4}$/.test(y) ? await db.race.findFirst({ where: { slug, season: { year: Number(y), series: seriesWhere(kind) } }, select: { id: true, name: true, season: SEASON_REF } }) : null;
      return r ? { field: "raceId", id: r.id, label: raceLabel(r), ref: `race:${v}` } : fail();
    }
    default: {
      const d = await db.contentDocument.findFirst({ where: { slug: v }, select: { id: true, title: true } });
      return d ? { field: "documentId", id: d.id, label: d.title, ref: `document:${v}` } : fail();
    }
  }
}

/** "grand-national/1987/slug" → that series and the rest; anything else is the premier series. */
function splitSeries(v: string) {
  const other = v.startsWith(`${GRAND_NATIONAL_SLUG}/`);
  return { kind: other ? ("grand-national" as const) : ("premier" as const), rest: other ? v.slice(GRAND_NATIONAL_SLUG.length + 1) : v };
}

/** Describe a row's linked record for display: the first non-null target. */
export function refOf(row: {
  person?: { slug: string; firstName: string; lastName: string; suffix: string | null } | null;
  team?: { slug: string; name: string } | null;
  track?: { slug: string; name: string } | null;
  manufacturer?: { slug: string; name: string } | null;
  season?: SeasonRef | null;
  race?: RaceRef | null;
  document?: { id: string; title: string; slug: string | null } | null;
}): { label: string; ref: string; href: string | null } | null {
  if (row.person) return { label: displayName(row.person), ref: `driver:${row.person.slug}`, href: `/drivers/${row.person.slug}` };
  if (row.race) return { label: raceLabel(row.race), ref: `race:${refPrefix(row.race.season.series)}${row.race.season.year}/${row.race.slug}`, href: racePath(row.race) };
  if (row.team) return { label: row.team.name, ref: `team:${row.team.slug}`, href: `/teams/${row.team.slug}` };
  if (row.track) return { label: row.track.name, ref: `track:${row.track.slug}`, href: `/tracks/${row.track.slug}` };
  if (row.manufacturer) return { label: row.manufacturer.name, ref: `manufacturer:${row.manufacturer.slug}`, href: `/manufacturers/${row.manufacturer.slug}` };
  if (row.season) return { label: seasonLabel(row.season), ref: `season:${refPrefix(row.season.series)}${row.season.year}`, href: seasonPath(row.season) };
  if (row.document) return { label: row.document.title, ref: `document:${row.document.slug ?? row.document.id}`, href: `/admin/content/${row.document.id}` };
  return null;
}

export const REF_INCLUDE = {
  person: { select: { slug: true, firstName: true, lastName: true, suffix: true } },
  team: { select: { slug: true, name: true } },
  track: { select: { slug: true, name: true } },
  manufacturer: { select: { slug: true, name: true } },
  season: SEASON_REF,
  race: { select: { slug: true, name: true, season: SEASON_REF } },
} as const;

/** Slugs offered as suggestions in reference inputs. */
export async function refSuggestions() {
  const [people, teams, tracks, makes] = await Promise.all([
    db.person.findMany({ select: { slug: true, firstName: true, lastName: true, suffix: true }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }] }),
    db.team.findMany({ select: { slug: true, name: true }, orderBy: { name: "asc" } }),
    db.track.findMany({ select: { slug: true, name: true }, orderBy: { name: "asc" } }),
    db.manufacturer.findMany({ select: { slug: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return [
    ...people.map((p) => ({ value: `driver:${p.slug}`, label: displayName(p) })),
    ...teams.map((t) => ({ value: `team:${t.slug}`, label: t.name })),
    ...tracks.map((t) => ({ value: `track:${t.slug}`, label: t.name })),
    ...makes.map((m) => ({ value: `manufacturer:${m.slug}`, label: m.name })),
  ];
}
