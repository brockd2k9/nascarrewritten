import "server-only";
import type { Db } from "@/lib/db";
import { ARCHIVE_FIRST_YEAR } from "@/lib/universe";
import { universeOf } from "@/editorial/analyze";
import { verifyStats } from "@/stats/db";
import type { Finding } from "./continuity";
import { seasonProgress, type SeasonProgress, type YearFacts } from "./stages";

export interface ArchiveProgress {
  years: number[];
  facts: Map<number, YearFacts>;
  progress: Map<number, SeasonProgress>;
  statsVerified: boolean;
  statsDiscrepancies: number;
}

/**
 * Load the facts behind every season's stage, straight from the records.
 * One pass over the premier series; a handful of grouped queries.
 */
export async function loadArchiveProgress(client: Db, opts: { years?: number[] } = {}): Promise<ArchiveProgress> {
  const u = await universeOf(client);
  const allYears: number[] = [];
  for (let y = ARCHIVE_FIRST_YEAR; y <= u.lastCompletedYear; y++) allYears.push(y);
  const years = opts.years ?? allYears;
  const series = await client.series.findFirst({ where: { isPremier: true }, orderBy: { sortOrder: "asc" }, select: { id: true } });

  const [plans, research, seasons, verify, runs, exceptions] = await Promise.all([
    client.seasonPlan.findMany({
      where: { year: { in: years } },
      include: { standings: { select: { position: true, personId: true } }, _count: { select: { items: true } } },
    }),
    client.researchReference.groupBy({ by: ["seasonYear"], where: { seasonYear: { in: years } }, _count: { _all: true } }),
    client.season.findMany({
      where: { seriesId: series?.id ?? "-", year: { in: years } },
      select: {
        id: true,
        year: true,
        isLocked: true,
        status: true,
        driverPointsSystemId: true,
        scheduledRaceCount: true,
        updatedAt: true,
        races: {
          select: {
            id: true,
            status: true,
            resultsState: true,
            countsForPoints: true,
            date: true,
            poleEntryId: true,
            poleNotAwarded: true,
            cautions: true,
            leadChanges: true,
            updatedAt: true,
          },
        },
      },
    }),
    verifyStats(client),
    client.continuityRun.findMany({ orderBy: { ranAt: "desc" }, take: 25, select: { ranAt: true, yearFrom: true, yearTo: true, findings: true } }),
    client.continuityException.findMany({ select: { findingKey: true } }),
  ]);
  const excepted = new Set(exceptions.map((e) => e.findingKey));
  const seasonIds = seasons.map((s) => s.id);
  const raceIds = seasons.flatMap((s) => s.races.map((r) => r.id));

  const [entryCounts, finals, summaries, recaps, review] = await Promise.all([
    raceIds.length
      ? client.raceEntry.groupBy({
          by: ["raceId"],
          where: { raceId: { in: raceIds } },
          _count: { _all: true, driverId: true, teamId: true, manufacturerId: true, qualifyingPosition: true },
          _max: { updatedAt: true },
        })
      : Promise.resolve([]),
    client.standingsRow.findMany({ where: { seasonId: { in: seasonIds }, isFinal: true, championship: "DRIVER", position: { in: [1, 2] } }, select: { seasonId: true, position: true, driverId: true } }),
    client.contentDocument.findMany({ where: { kind: "SEASON_SUMMARY", seasonId: { in: seasonIds }, publishedRevisionId: { not: null } }, select: { seasonId: true } }),
    client.contentDocument.findMany({ where: { kind: "RACE_RECAP", raceId: { in: raceIds }, publishedRevisionId: { not: null } }, select: { raceId: true } }),
    client.contentDocument.findMany({
      where: { needsReview: true, publishedRevisionId: { not: null }, OR: [{ seasonId: { in: seasonIds } }, { raceId: { in: raceIds } }] },
      select: { seasonId: true, race: { select: { seasonId: true } } },
    }),
  ]);
  const entryByRace = new Map(entryCounts.map((e) => [e.raceId, e]));
  const recapRaces = new Set(recaps.map((r) => r.raceId));

  const facts = new Map<number, YearFacts>();
  const progress = new Map<number, SeasonProgress>();
  for (const year of years) {
    const plan = plans.find((p) => p.year === year) ?? null;
    const season = seasons.find((s) => s.year === year) ?? null;
    const races = season?.races ?? [];
    const live = races.filter((r) => r.status !== "CANCELLED");
    const published = live.filter((r) => r.resultsState === "PUBLISHED");
    let total = 0;
    let withoutDriver = 0;
    let withoutTeam = 0;
    let withoutMake = 0;
    let last: Date | null = season?.updatedAt ?? null;
    const bump = (d: Date | null | undefined) => {
      if (d && (!last || d > last)) last = d;
    };
    for (const r of races) {
      bump(r.updatedAt);
      const c = entryByRace.get(r.id);
      if (!c) continue;
      total += c._count._all;
      withoutDriver += c._count._all - c._count.driverId;
      withoutTeam += c._count._all - c._count.teamId;
      withoutMake += c._count._all - c._count.manufacturerId;
      bump(c._max.updatedAt);
    }
    const calc = (pos: number) => finals.find((f) => f.seasonId === season?.id && f.position === pos)?.driverId ?? null;
    const run = runs.find((r) => (r.yearFrom == null || r.yearFrom <= year) && (r.yearTo == null || r.yearTo >= year));
    const runFindings = run ? ((run.findings as unknown as Finding[]) ?? []).filter((f) => f.year === year && !excepted.has(f.key)) : [];
    const f: YearFacts = {
      year,
      plan: plan
        ? {
            status: plan.status,
            championId: plan.standings.find((s) => s.position === 1)?.personId ?? null,
            runnerUpId: plan.standings.find((s) => s.position === 2)?.personId ?? null,
            standingsCount: plan.standings.length,
            itemCount: plan._count.items,
            plannedRaceCount: plan.plannedRaceCount,
            pointsSystemId: plan.pointsSystemId,
            completedAt: plan.completedAt,
          }
        : null,
      research: research.find((r) => r.seasonYear === year)?._count._all ?? 0,
      season: season ? { id: season.id, isLocked: season.isLocked, status: season.status, driverPointsSystemId: season.driverPointsSystemId, scheduledRaceCount: season.scheduledRaceCount } : null,
      races: {
        total: races.length,
        cancelled: races.length - live.length,
        points: live.filter((r) => r.countsForPoints).length,
        dated: races.filter((r) => r.date).length,
        published: published.length,
        draft: live.filter((r) => r.resultsState === "DRAFT").length,
        withQualifying: published.filter((r) => r.poleEntryId || r.poleNotAwarded || (entryByRace.get(r.id)?._count.qualifyingPosition ?? 0) > 0).length,
        withRaceDay: published.filter((r) => r.cautions != null || r.leadChanges != null).length,
      },
      entries: { total, withoutDriver, withoutTeam, withoutMake },
      calcChampionId: calc(1),
      calcRunnerUpId: calc(2),
      hasFinalStandings: calc(1) != null,
      statsVerified: verify.ok,
      summaryPublished: summaries.some((s) => s.seasonId === season?.id),
      recapsPublished: published.filter((r) => recapRaces.has(r.id)).length,
      textsNeedingReview: review.filter((d) => d.seasonId === season?.id || (d.race && d.race.seasonId === season?.id)).length,
      continuity: run ? { ranAt: run.ranAt, errors: runFindings.filter((x) => x.level === "error").length, warnings: runFindings.filter((x) => x.level === "warning").length } : null,
      lastDataChange: last,
    };
    facts.set(year, f);
    progress.set(year, seasonProgress(f));
  }
  return { years, facts, progress, statsVerified: verify.ok, statsDiscrepancies: verify.discrepancies.length };
}
