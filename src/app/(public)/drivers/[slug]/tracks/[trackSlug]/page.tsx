import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { dec, pts } from "@/components/ui/StatBits";
import { Val } from "@/components/ui/Val";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { displayName, fmtMoney, humanize } from "@/lib/format";
import { visible } from "@/lib/queries/visibility";
import { getAllSeries, getSeriesBySlug } from "@/lib/queries/public";
import { racePath, seriesLabel } from "@/lib/series";
import { getUniverse } from "@/lib/universe";
import { STATUS_SHORT, type ResultStatus } from "@/lib/validation/results";

type Props = { params: Promise<{ slug: string; trackSlug: string }>; searchParams: Promise<{ series?: string }> };

async function load(slug: string, trackSlug: string) {
  const u = await getUniverse();
  const [person, track] = await Promise.all([
    db.person.findFirst({ where: { ...visible.person(u), slug }, select: { id: true, slug: true, firstName: true, lastName: true, suffix: true } }),
    db.track.findFirst({ where: { ...visible.track(u), slug: trackSlug }, select: { id: true, slug: true, name: true } }),
  ]);
  return { person, track };
}

export async function generateMetadata({ params }: Props) {
  const { slug, trackSlug } = await params;
  const { person, track } = await load(slug, trackSlug);
  return { title: person && track ? `${displayName(person)} at ${track.name}` : "Driver at track" };
}

/** A driver's race-by-race log at one track. Rows come from entries the engine counted (EntryStat). */
export default async function DriverTrackPage({ params, searchParams }: Props) {
  const { slug, trackSlug } = await params;
  const { series: seriesSlug } = await searchParams;
  const { person, track } = await load(slug, trackSlug);
  // One series at a time (default: the premier series); never a combined log.
  const series = seriesSlug ? await getSeriesBySlug(seriesSlug) : (await getAllSeries()).find((s) => s.isPremier);
  if (!person || !track || !series) notFound();
  const seasonIds = (await db.season.findMany({ where: { seriesId: series.id }, select: { id: true } })).map((s) => s.id);
  const [line, stats] = await Promise.all([
    db.statLine.findFirst({ where: { scope: "TRACK", subjectType: "DRIVER", subjectId: person.id, trackId: track.id, seriesId: series.id } }),
    db.entryStat.findMany({ where: { driverId: person.id, trackId: track.id, seasonId: { in: seasonIds } } }),
  ]);
  const entries = await db.raceEntry.findMany({
    where: { id: { in: stats.map((s) => s.entryId) } },
    include: {
      race: { select: { name: true, slug: true, date: true, datePrecision: true, sequence: true, season: { select: { year: true } }, layout: { select: { name: true } } } },
      team: { select: { name: true, slug: true } },
    },
  });
  entries.sort((a, b) => a.race.season.year - b.race.season.year || a.race.sequence - b.race.sequence);
  const es = new Map(stats.map((s) => [s.entryId, s]));

  return (
    <>
      <nav className="display text-sm tracking-wider mb-2 text-ink-3">
        <Link className="hover:text-red" href={`/drivers/${person.slug}`}>← {displayName(person)}</Link>
      </nav>
      <SectionHeading as="h1" kicker={series.isPremier ? displayName(person) : `${displayName(person)} · ${seriesLabel(series)}`}>
        At {track.name}
      </SectionHeading>
      {line && (
        <p className="-mt-1 mb-6 text-sm text-ink-2">
          {line.starts} starts · {line.wins} wins · {line.poles} poles · {line.top5} top 5 · {line.top10} top 10 · {line.lapsLed}
          {line.lapsLedKnown < line.starts ? "+" : ""} laps led · average finish {dec(line.avgFinish, 1) ?? "unknown"} ·{" "}
          <Link className="link" href={`/tracks/${track.slug}`}>track profile</Link>
        </p>
      )}
      {entries.length === 0 ? (
        <EmptyState title={`No results for this driver at ${track.name} are on file.`} />
      ) : (
        <div className="overflow-x-auto">
          <table className="agate">
            <thead>
              <tr>
                <th>Year</th>
                <th>Race</th>
                <th>Layout</th>
                <th>Team</th>
                <th className="r">#</th>
                <th className="r">St</th>
                <th className="r">Fin</th>
                <th className="r">Laps</th>
                <th className="r">Led</th>
                <th>Status</th>
                <th className="r">Pts</th>
                <th className="r">Money</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => {
                const s = es.get(e.id);
                return (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap">{formatPartialDate(e.race.date, e.race.datePrecision, "short") ?? e.race.season.year}</td>
                    <td>
                      <Link className="link" href={racePath(series, e.race.season.year, e.race.slug)}>{e.race.name}</Link>
                      {s?.isWin && <span className="ml-1 text-xs display text-red">Win</span>}
                      {s?.isPole && <span className="ml-1 text-xs display text-red">Pole</span>}
                      {!s?.countsForStats && <span className="ml-1 text-xs display text-ink-3">non-stat</span>}
                    </td>
                    <td><Val v={e.race.layout?.name} /></td>
                    <td>{e.team ? <Link className="link" href={`/teams/${e.team.slug}`}>{e.team.name}</Link> : <Val v={null} />}</td>
                    <td className="r"><Val v={e.carNumber} /></td>
                    <td className="r"><Val v={e.startPosition} /></td>
                    <td className="r font-semibold"><Val v={e.finishPosition} /></td>
                    <td className="r"><Val v={e.lapsCompleted} /></td>
                    <td className="r"><Val v={e.lapsLed} /></td>
                    <td>{STATUS_SHORT[e.entryOutcome as ResultStatus] ?? humanize(e.entryOutcome)}{e.finishStatusText && e.entryOutcome !== "FINISHED" ? ` — ${e.finishStatusText}` : ""}</td>
                    <td className="r"><Val v={pts(s?.driverPoints)} /></td>
                    <td className="r"><Val v={fmtMoney(e.prizeMoney)} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
