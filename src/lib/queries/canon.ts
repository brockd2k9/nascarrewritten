import "server-only";
import type { Db } from "@/lib/db";
import type { ArchiveProgress } from "@/canon/progress";
import { STAGES, type Stage } from "@/canon/stages";

export interface Completion {
  years: number;
  complete: number;
  stages: Record<Stage, number>;
  races: { entered: number; expected: number; yearsWithoutExpected: number };
  results: { published: number; live: number; entries: number };
  champions: { approved: number; verified: number; conflicts: number };
  qualifyingMissing: number;
  recapsMissing: number;
  summariesMissing: number;
  biosMissing: number;
  textsNeedingReview: number;
  openReviewFlags: number;
  continuity: { errors: number; warnings: number; unchecked: number; stale: number };
  records: {
    drivers: number;
    driversNoBirth: number;
    driversNoDebut: number;
    teams: number;
    teamsNoFounded: number;
    makes: number;
    makesNoParticipation: number;
    tracks: number;
    tracksNoOpened: number;
  };
}

/** Archive completion, counted from the records (never estimated). */
export async function archiveCompletion(client: Db, p: ArchiveProgress, range: { from: number; to: number }): Promise<Completion> {
  const years = p.years.filter((y) => y >= range.from && y <= range.to);
  const stages = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  const c: Completion = {
    years: years.length,
    complete: 0,
    stages,
    races: { entered: 0, expected: 0, yearsWithoutExpected: 0 },
    results: { published: 0, live: 0, entries: 0 },
    champions: { approved: 0, verified: 0, conflicts: 0 },
    qualifyingMissing: 0,
    recapsMissing: 0,
    summariesMissing: 0,
    biosMissing: 0,
    textsNeedingReview: 0,
    openReviewFlags: 0,
    continuity: { errors: 0, warnings: 0, unchecked: 0, stale: 0 },
    records: { drivers: 0, driversNoBirth: 0, driversNoDebut: 0, teams: 0, teamsNoFounded: 0, makes: 0, makesNoParticipation: 0, tracks: 0, tracksNoOpened: 0 },
  };
  const seasonIds: string[] = [];
  for (const y of years) {
    const f = p.facts.get(y)!;
    const pr = p.progress.get(y)!;
    stages[pr.stage]++;
    if (pr.stage === "COMPLETE") c.complete++;
    if (f.season) seasonIds.push(f.season.id);
    const expected = f.plan?.plannedRaceCount ?? f.season?.scheduledRaceCount ?? null;
    c.races.entered += f.races.points;
    if (expected == null) c.races.yearsWithoutExpected++;
    else c.races.expected += expected;
    c.results.published += f.races.published;
    c.results.live += f.races.total - f.races.cancelled;
    c.results.entries += f.entries.total;
    if (f.plan?.status === "APPROVED" && f.plan.championId) c.champions.approved++;
    const champ = pr.steps.find((s) => s.key === "champion")!;
    if (champ.state === "done") c.champions.verified++;
    if (champ.state === "blocked") c.champions.conflicts++;
    c.qualifyingMissing += f.races.published - f.races.withQualifying;
    c.recapsMissing += Math.max(0, f.races.published - f.recapsPublished);
    if (f.races.published && !f.summaryPublished) c.summariesMissing++;
    c.textsNeedingReview += f.textsNeedingReview;
    if (!f.continuity) {
      if (f.races.total || f.plan) c.continuity.unchecked++;
    } else {
      c.continuity.errors += f.continuity.errors;
      c.continuity.warnings += f.continuity.warnings;
      if (f.lastDataChange && f.continuity.ranAt < f.lastDataChange) c.continuity.stale++;
    }
  }

  const [drivers, driversNoBirth, driversNoDebut, teams, teamsNoFounded, makes, makesNoParticipation, tracks, tracksNoOpened, raced, bios, flags] = await Promise.all([
    client.person.count({ where: { roles: { has: "DRIVER" } } }),
    client.person.count({ where: { roles: { has: "DRIVER" }, birthDate: null } }),
    client.person.count({ where: { roles: { has: "DRIVER" }, debutYear: null } }),
    client.team.count(),
    client.team.count({ where: { foundedYear: null } }),
    client.manufacturer.count(),
    client.manufacturer.count({ where: { firstYear: null } }),
    client.track.count(),
    client.track.count({ where: { openedYear: null } }),
    seasonIds.length
      ? client.raceEntry.findMany({ where: { race: { seasonId: { in: seasonIds } }, driverId: { not: null } }, distinct: ["driverId"], select: { driverId: true } })
      : Promise.resolve([]),
    client.contentDocument.findMany({ where: { kind: "BIOGRAPHY", publishedRevisionId: { not: null }, personId: { not: null } }, select: { personId: true } }),
    client.contentReviewFlag.count({ where: { resolvedAt: null } }),
  ]);
  const withBio = new Set(bios.map((b) => b.personId));
  c.biosMissing = raced.filter((r) => !withBio.has(r.driverId)).length;
  c.openReviewFlags = flags;
  c.records = { drivers, driversNoBirth, driversNoDebut, teams, teamsNoFounded, makes, makesNoParticipation, tracks, tracksNoOpened };
  return c;
}

export const ENTITY_FILTERS = ["drivers", "teams", "manufacturers", "tracks"] as const;
export type EntityFilter = (typeof ENTITY_FILTERS)[number];

/** Records of one type with gaps the canon still has to establish. */
export async function entityGaps(client: Db, entity: EntityFilter) {
  switch (entity) {
    case "drivers": {
      const rows = await client.person.findMany({
        where: { roles: { has: "DRIVER" }, OR: [{ birthDate: null }, { debutYear: null }, { canonStatus: "UNREVIEWED" }] },
        select: { id: true, firstName: true, lastName: true, suffix: true, birthDate: true, debutYear: true, canonStatus: true },
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
        take: 200,
      });
      return rows.map((r) => ({
        id: r.id,
        href: `/admin/people/${r.id}`,
        name: [r.firstName, r.lastName, r.suffix].filter(Boolean).join(" "),
        gaps: [!r.birthDate && "birth date", r.debutYear == null && "debut season", r.canonStatus === "UNREVIEWED" && "canon review"].filter(Boolean) as string[],
      }));
    }
    case "teams": {
      const rows = await client.team.findMany({
        where: { OR: [{ foundedYear: null }, { ownerships: { none: {} } }, { canonStatus: "UNREVIEWED" }] },
        select: { id: true, name: true, foundedYear: true, canonStatus: true, _count: { select: { ownerships: true } } },
        orderBy: { name: "asc" },
        take: 200,
      });
      return rows.map((r) => ({
        id: r.id,
        href: `/admin/teams/${r.id}`,
        name: r.name,
        gaps: [r.foundedYear == null && "formation year", !r._count.ownerships && "ownership", r.canonStatus === "UNREVIEWED" && "canon review"].filter(Boolean) as string[],
      }));
    }
    case "manufacturers": {
      const rows = await client.manufacturer.findMany({ where: { firstYear: null }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 200 });
      return rows.map((r) => ({ id: r.id, href: `/admin/manufacturers/${r.id}`, name: r.name, gaps: ["participation years"] }));
    }
    case "tracks": {
      const rows = await client.track.findMany({
        where: { OR: [{ openedYear: null }, { layouts: { none: {} } }, { canonStatus: "UNREVIEWED" }] },
        select: { id: true, name: true, openedYear: true, canonStatus: true, _count: { select: { layouts: true } } },
        orderBy: { name: "asc" },
        take: 200,
      });
      return rows.map((r) => ({
        id: r.id,
        href: `/admin/tracks/${r.id}`,
        name: r.name,
        gaps: [r.openedYear == null && "opening year", !r._count.layouts && "configuration", r.canonStatus === "UNREVIEWED" && "canon review"].filter(Boolean) as string[],
      }));
    }
  }
}
