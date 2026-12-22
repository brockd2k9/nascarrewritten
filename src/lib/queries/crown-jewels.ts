import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { getUniverse } from "@/lib/universe";
import { CROWN_JEWELS, crownJewelsOf, type JewelEntry, type JewelKey } from "@/stats/crown-jewels";
import { visible } from "./visibility";

/** Every crown jewel race the public can see, oldest first, with the jewel it is. */
export const crownJewelRaces = cache(async () => {
  const u = await getUniverse();
  const races = await db.race.findMany({
    where: {
      ...visible.race(u),
      // Everything the rules in stats/crown-jewels.ts could pick, plus overrides.
      OR: [{ crownJewel: { not: null } }, ...["daytona", "darlington", "charlotte", "lowe", "indianapolis", "talladega", "alabama international"].map((name) => ({ track: { name: { contains: name, mode: "insensitive" as const } } }))],
    },
    select: { id: true, seasonId: true, sequence: true, name: true, slug: true, type: true, date: true, status: true, crownJewel: true, track: { select: { name: true } }, season: { select: { year: true } } },
    orderBy: [{ season: { year: "asc" } }, { sequence: "asc" }],
  });
  const jewels = crownJewelsOf(races.map((r) => ({ ...r, trackName: r.track.name })));
  return races.flatMap((r) => (jewels.has(r.id) ? [{ id: r.id, seasonId: r.seasonId, year: r.season.year, name: r.name, slug: r.slug, status: r.status, jewel: jewels.get(r.id)! }] : []));
});

/** The jewels that exist in the universe so far (one never yet scheduled is not shown). */
export async function currentJewels() {
  const have = new Set((await crownJewelRaces()).map((r) => r.jewel));
  return CROWN_JEWELS.filter((j) => have.has(j.key));
}

type Subject = "driverId" | "teamId" | "manufacturerId";

/** Entries in crown jewel races, as counted by the statistics engine. */
export async function crownJewelEntries(filter: { jewel?: JewelKey } & Partial<Record<Subject, string>> = {}) {
  const { jewel, ...subject } = filter;
  const races = new Map((await crownJewelRaces()).filter((r) => !jewel || r.jewel === jewel).map((r) => [r.id, r]));
  const stats = await db.entryStat.findMany({
    where: { raceId: { in: [...races.keys()] }, countsForStats: true, ...subject },
    select: { entryId: true, raceId: true, seasonId: true, driverId: true, teamId: true, manufacturerId: true, isStart: true, isWin: true, isPole: true, isTop5: true, isTop10: true },
  });
  const facts = new Map((await db.raceEntry.findMany({ where: { id: { in: stats.map((s) => s.entryId) } }, select: { id: true, lapsLed: true, finishPosition: true } })).map((e) => [e.id, e]));
  return stats.map((s) => ({ ...s, jewel: races.get(s.raceId)!.jewel, lapsLed: facts.get(s.entryId)?.lapsLed ?? null, finishPosition: facts.get(s.entryId)?.finishPosition ?? null }));
}

export type CrownJewelEntry = Awaited<ReturnType<typeof crownJewelEntries>>[number];
export const forSubject = (entries: CrownJewelEntry[], subject: Subject): JewelEntry[] => entries.map((e) => ({ ...e, subjectId: e[subject] }));
