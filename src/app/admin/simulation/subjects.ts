import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import type { SubjectType } from "@/simulation/attributes";

/** URL segment ↔ rating subject, and how to list and name each kind of subject. */

export const SEGMENTS = { driver: "DRIVER", team: "TEAM", manufacturer: "MANUFACTURER", track: "TRACK_LAYOUT" } as const satisfies Record<string, SubjectType>;
export type Segment = keyof typeof SEGMENTS;
export const isSegment = (s: string): s is Segment => s in SEGMENTS;

export const SUBJECT_TITLE: Record<Segment, { plural: string; singular: string; archiveHref: (id: string, extra?: string) => string }> = {
  driver: { plural: "Driver Management", singular: "Driver", archiveHref: (id) => `/admin/people/${id}` },
  team: { plural: "Team Management", singular: "Team", archiveHref: (id) => `/admin/teams/${id}` },
  manufacturer: { plural: "Manufacturer Management", singular: "Manufacturer", archiveHref: (id) => `/admin/manufacturers/${id}` },
  track: { plural: "Tracks", singular: "Track layout", archiveHref: (_id, trackId) => `/admin/tracks/${trackId}` },
};

export interface SubjectRow {
  id: string;
  name: string;
  detail: string | null;
  trackId?: string;
}

/** Subjects matching a search (or, without one, those that already have ratings). */
export async function listSubjects(seg: Segment, q: string, ratedIds: string[]): Promise<SubjectRow[]> {
  const take = 100;
  const search = q.trim();
  if (seg === "driver") {
    const where: Prisma.PersonWhereInput = search
      ? { OR: [{ lastName: { contains: search, mode: "insensitive" } }, { firstName: { contains: search, mode: "insensitive" } }, { slug: { contains: search, mode: "insensitive" } }] }
      : { id: { in: ratedIds } };
    const rows = await db.person.findMany({ where, take, orderBy: [{ lastName: "asc" }, { firstName: "asc" }], select: { id: true, firstName: true, lastName: true, suffix: true, slug: true, debutYear: true } });
    return rows.map((p) => ({ id: p.id, name: displayName(p), detail: p.debutYear ? `debut ${p.debutYear} · ${p.slug}` : p.slug }));
  }
  if (seg === "team") {
    const rows = await db.team.findMany({ where: search ? { name: { contains: search, mode: "insensitive" } } : { id: { in: ratedIds } }, take, orderBy: { name: "asc" }, select: { id: true, name: true, slug: true } });
    return rows.map((t) => ({ id: t.id, name: t.name, detail: t.slug }));
  }
  if (seg === "manufacturer") {
    const rows = await db.manufacturer.findMany({ where: search ? { name: { contains: search, mode: "insensitive" } } : {}, take, orderBy: { name: "asc" }, select: { id: true, name: true } });
    return rows.map((m) => ({ id: m.id, name: m.name, detail: null }));
  }
  const rows = await db.trackLayout.findMany({
    where: search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { track: { name: { contains: search, mode: "insensitive" } } }] } : { id: { in: ratedIds } },
    take,
    orderBy: [{ track: { name: "asc" } }, { name: "asc" }],
    select: { id: true, name: true, surface: true, lengthMiles: true, trackId: true, track: { select: { name: true } } },
  });
  return rows.map((l) => ({ id: l.id, name: `${l.track.name} — ${l.name}`, detail: `${l.surface.toLowerCase()}${l.lengthMiles ? ` · ${l.lengthMiles.toString()} mi` : ""}`, trackId: l.trackId }));
}

export async function findSubject(seg: Segment, id: string): Promise<SubjectRow | null> {
  if (seg === "driver") {
    const p = await db.person.findUnique({ where: { id }, select: { id: true, firstName: true, lastName: true, suffix: true, slug: true } });
    return p && { id: p.id, name: displayName(p), detail: p.slug };
  }
  if (seg === "team") {
    const t = await db.team.findUnique({ where: { id }, select: { id: true, name: true, slug: true } });
    return t && { id: t.id, name: t.name, detail: t.slug };
  }
  if (seg === "manufacturer") {
    const m = await db.manufacturer.findUnique({ where: { id }, select: { id: true, name: true } });
    return m && { id: m.id, name: m.name, detail: null };
  }
  const l = await db.trackLayout.findUnique({ where: { id }, select: { id: true, name: true, surface: true, trackId: true, track: { select: { name: true } } } });
  return l && { id: l.id, name: `${l.track.name} — ${l.name}`, detail: l.surface.toLowerCase(), trackId: l.trackId };
}
