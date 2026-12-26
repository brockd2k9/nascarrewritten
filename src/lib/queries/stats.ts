import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { getUniverse } from "@/lib/universe";
import { visible } from "./visibility";
import { racePath, seasonPath, seriesLabel } from "@/lib/series";

/**
 * Read helpers for public pages. All numbers come from the derived tables the
 * statistics engine writes — pages never recalculate statistics themselves.
 */

export interface EntityRef {
  name: string;
  /** null when the entity has no public page (hidden, or not yet in the universe). */
  href: string | null;
}

/** Resolve ids of mixed subject types to display names and public links. */
export const resolveRefs = cache(async (key: string) => {
  const ids = JSON.parse(key) as { people: string[]; teams: string[]; makes: string[]; tracks: string[]; races: string[]; seasons: string[]; layouts: string[] };
  const u = await getUniverse();
  const [people, visiblePeople, teams, makes, tracks, races, seasons, layouts] = await Promise.all([
    db.person.findMany({ where: { id: { in: ids.people } }, select: { id: true, firstName: true, lastName: true, suffix: true, slug: true } }),
    db.person.findMany({ where: { id: { in: ids.people }, ...visible.person(u) }, select: { id: true } }),
    db.team.findMany({ where: { id: { in: ids.teams } }, select: { id: true, name: true, slug: true } }),
    db.manufacturer.findMany({ where: { id: { in: ids.makes } }, select: { id: true, name: true, slug: true } }),
    db.track.findMany({ where: { id: { in: ids.tracks } }, select: { id: true, name: true, slug: true } }),
    db.race.findMany({ where: { id: { in: ids.races } }, select: { id: true, name: true, slug: true, season: { select: { year: true, series: { select: { slug: true, isPremier: true, name: true, shortName: true } } } } } }),
    db.season.findMany({ where: { id: { in: ids.seasons } }, select: { id: true, year: true, series: { select: { slug: true, isPremier: true, name: true, shortName: true } } } }),
    db.trackLayout.findMany({ where: { id: { in: ids.layouts } }, select: { id: true, name: true, lengthMiles: true } }),
  ]);
  const pub = new Set(visiblePeople.map((p) => p.id));
  const m = new Map<string, EntityRef>();
  for (const p of people) m.set(`DRIVER:${p.id}`, { name: displayName(p), href: pub.has(p.id) ? `/drivers/${p.slug}` : null });
  for (const t of teams) m.set(`TEAM:${t.id}`, { name: t.name, href: `/teams/${t.slug}` });
  for (const x of makes) m.set(`MANUFACTURER:${x.id}`, { name: x.name, href: `/manufacturers/${x.slug}` });
  for (const t of tracks) m.set(`TRACK:${t.id}`, { name: t.name, href: `/tracks/${t.slug}` });
  // Races and seasons of a series other than the premier one name their series.
  for (const r of races) m.set(`RACE:${r.id}`, { name: `${r.season.year} ${r.name}${r.season.series.isPremier ? "" : ` (${seriesLabel(r.season.series)})`}`, href: racePath(r.season.series, r.season.year, r.slug) });
  for (const s of seasons) m.set(`SEASON:${s.id}`, { name: `${s.year} ${s.series.isPremier ? "season" : `${seriesLabel(s.series)} season`}`, href: seasonPath(s.series, s.year) });
  for (const l of layouts) m.set(`LAYOUT:${l.id}`, { name: `${l.name}${l.lengthMiles ? ` (${Number(l.lengthMiles)} mi)` : ""}`, href: null });
  return m;
});

export class RefCollector {
  people = new Set<string>();
  teams = new Set<string>();
  makes = new Set<string>();
  tracks = new Set<string>();
  races = new Set<string>();
  seasons = new Set<string>();
  layouts = new Set<string>();
  add(type: string, id: string | null | undefined) {
    if (!id) return this;
    if (type === "DRIVER") this.people.add(id);
    else if (type === "TEAM") this.teams.add(id);
    else if (type === "MANUFACTURER") this.makes.add(id);
    else if (type === "TRACK") this.tracks.add(id);
    else if (type === "RACE") this.races.add(id);
    else if (type === "SEASON") this.seasons.add(id);
    else if (type === "LAYOUT") this.layouts.add(id);
    else if (type === "OWNER_CAR") this.teams.add(id.split("#")[0]!);
    return this;
  }
  async resolve() {
    const key = JSON.stringify({
      people: [...this.people].sort(),
      teams: [...this.teams].sort(),
      makes: [...this.makes].sort(),
      tracks: [...this.tracks].sort(),
      races: [...this.races].sort(),
      seasons: [...this.seasons].sort(),
      layouts: [...this.layouts].sort(),
    });
    const m = await resolveRefs(key);
    return (type: string, id: string | null | undefined): EntityRef => {
      if (!id) return { name: "Unknown", href: null };
      if (type === "OWNER_CAR") {
        const [teamId, car] = id.split("#");
        const t = m.get(`TEAM:${teamId}`);
        return { name: `${t?.name ?? "Unknown team"} #${car}`, href: t?.href ?? null };
      }
      return m.get(`${type}:${id}`) ?? { name: "Unknown", href: null };
    };
  }
}

export const num = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? null : Number(v.toString()));

/** Most recent successful engine run (shown as "statistics as of"). */
export const lastStatsRun = cache(async () => db.statsRun.findFirst({ where: { status: "SUCCEEDED" }, orderBy: { startedAt: "desc" }, select: { startedAt: true, engineVersion: true } }));

/** Rounds that have standings for a season and championship, in order. */
export async function standingsRounds(seasonId: string, championship: "DRIVER" | "OWNER") {
  const rows = await db.standingsRow.findMany({
    where: { seasonId, championship },
    distinct: ["round"],
    orderBy: { round: "asc" },
    select: { round: true, raceId: true, isFinal: true },
  });
  return rows;
}

/** Standings after a round (default: the latest). */
export async function standingsAfter(seasonId: string, championship: "DRIVER" | "OWNER", round?: number) {
  const rounds = await standingsRounds(seasonId, championship);
  if (!rounds.length) return { rounds, round: null, rows: [] };
  const r = round !== undefined && rounds.some((x) => x.round === round) ? round : rounds[rounds.length - 1]!.round;
  const rows = await db.standingsRow.findMany({ where: { seasonId, championship, round: r }, orderBy: [{ position: "asc" }, { subjectKey: "asc" }] });
  return { rounds, round: r, rows };
}

/** Subject ref for a standings row. */
export function standingsSubject(row: { driverId: string | null; teamId: string | null; carNumber: string | null; subjectKey: string }) {
  return row.driverId ? { type: "DRIVER", id: row.driverId } : { type: "OWNER_CAR", id: row.subjectKey };
}
