import type { Tx } from "@/lib/db";
import { db } from "@/lib/db";

/**
 * A season chapter from a Grand National (or any non-premier) simulation is
 * titled for its series, so it does not read as a second Cup chapter of the
 * same year: "A vs. B: the 1987 Grand National season".
 */
export function seriesSeasonTitle(title: string, year: number, series: string | null): string {
  if (!series) return title;
  const plain = `: the ${year} season`;
  return title.endsWith(plain) ? `${title.slice(0, -plain.length)}: the ${year} ${series} season` : title;
}

/** The short name of the one non-premier series the races belong to, or null. */
export async function nonPremierSeriesOf(raceIds: string[], client: Tx | typeof db = db): Promise<string | null> {
  if (!raceIds.length) return null;
  const rows = await client.race.findMany({ where: { id: { in: raceIds } }, select: { season: { select: { series: { select: { id: true, name: true, shortName: true, isPremier: true } } } } } });
  const series = new Map(rows.map((r) => [r.season.series.id, r.season.series]));
  if (series.size !== 1) return null;
  const s = [...series.values()][0]!;
  return s.isPremier ? null : (s.shortName ?? s.name);
}

/** The archive races a run's results were entered on. */
export function racesOf(run: { raceId: string | null; inputSnapshot: unknown }): string[] {
  const snap = run.inputSnapshot as { races?: { config?: { archiveRaceId?: string | null } }[] } | null;
  const ids = (snap?.races ?? []).map((r) => r.config?.archiveRaceId).filter((x): x is string => !!x);
  return ids.length ? [...new Set(ids)] : run.raceId ? [run.raceId] : [];
}
