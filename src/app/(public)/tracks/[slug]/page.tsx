import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { EmptyState } from "@/components/ui/EmptyState";
import { FactBox } from "@/components/ui/FactBox";
import { ArticleHeadlines } from "@/components/public/ArticleHeadlines";
import { ProfilePicture } from "@/components/public/ProfilePicture";
import { EditorialDoc, PhotoGallery } from "@/components/public/EditorialDoc";
import { TimelineList } from "@/components/public/TimelineList";
import { loadTimeline } from "@/editorial/timeline";
import { articlesAbout, photosFor } from "@/lib/queries/editorial";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { RecordGroups } from "@/components/public/RecordGroups";
import { Count, dec, Ref } from "@/components/ui/StatBits";
import { Val } from "@/components/ui/Val";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { fmtMiles, humanize, yearRange } from "@/lib/format";
import { findRedirect, getAllSeries, publishedContent } from "@/lib/queries/public";
import { SeriesTabs } from "@/components/public/SeriesTabs";
import { GRAND_NATIONAL_SLUG, racePath, seasonPath, seriesLabel } from "@/lib/series";
import { RefCollector } from "@/lib/queries/stats";
import { raceIsPast, visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ period?: string; series?: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const t = await db.track.findUnique({ where: { slug }, select: { name: true } });
  return { title: t?.name ?? "Track" };
}

export default async function TrackPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { period: periodParam, series: seriesParam } = await searchParams;
  const u = await getUniverse();
  // A track page shows one series at a time; the premier series by default.
  const allSeries = await getAllSeries();
  const premier = allSeries.find((s) => s.isPremier)!;
  const series = (seriesParam === "gn" ? allSeries.find((s) => s.slug === GRAND_NATIONAL_SLUG) : null) ?? premier;
  const track = await db.track.findFirst({
    where: { ...visible.track(u), slug },
    include: {
      names: { where: visible.startedBy(u), orderBy: { startYear: "asc" } },
      layouts: { where: { OR: [{ validFrom: null }, { validFrom: { lte: u.currentYear } }] }, orderBy: { validFrom: "asc" } },
      races: {
        where: visible.race(u, series.id),
        orderBy: [{ season: { year: "asc" } }, { sequence: "asc" }],
        include: { season: { select: { year: true } }, layout: { select: { name: true } } },
      },
    },
  });
  if (!track) {
    const r = await findRedirect("Track", slug);
    if (r) {
      const t = await db.track.findUnique({ where: { id: r.entityId }, select: { slug: true } });
      if (t) permanentRedirect(`/tracks/${t.slug}`);
    }
    notFound();
  }
  const [history, timeline, photos, articles] = await Promise.all([
    publishedContent(u, { kind: "TRACK_HISTORY", trackId: track.id }),
    loadTimeline(u, { trackId: track.id, detail: 2 }),
    photosFor(u, { trackId: track.id }),
    articlesAbout(u, { trackId: track.id }),
  ]);
  // A track's timeline: openings, reconfigurations and first victories — not every winner (the race list has those).
  const trackTimeline = timeline.filter((e) => e.category !== "MAJOR_VICTORY" || e.key.startsWith("fw:") || e.source === "curated");
  const seasonIds = (await db.season.findMany({ where: { seriesId: series.id }, select: { id: true } })).map((s) => s.id);
  const otherSeries = allSeries.filter((s) => s.id !== premier.id);
  const otherRaces = otherSeries.length ? await db.race.count({ where: { trackId: track.id, season: { seriesId: { in: otherSeries.map((s) => s.id) }, ...visible.anySeason(u) } } }) : 0;
  const [entryStats, raceStats, allRecords, driverLines, teamLines, makeLines, events] = await Promise.all([
    db.entryStat.findMany({ where: { trackId: track.id, seasonId: { in: seasonIds }, OR: [{ isWin: true }, { isPole: true }] }, select: { raceId: true, driverId: true, isWin: true, isPole: true } }),
    db.raceStat.findMany({ where: { trackId: track.id, seasonId: { in: seasonIds } } }),
    db.recordEntry.findMany({ where: { trackId: track.id, seriesId: series.id }, orderBy: [{ recordKey: "asc" }, { rank: "asc" }, { subjectId: "asc" }] }),
    db.statLine.findMany({ where: { scope: "TRACK", subjectType: "DRIVER", trackId: track.id, seriesId: series.id, starts: { gt: 0 } }, orderBy: [{ wins: "desc" }, { top5: "desc" }, { starts: "desc" }], take: 15 }),
    db.statLine.findMany({ where: { scope: "TRACK", subjectType: "TEAM", trackId: track.id, seriesId: series.id, starts: { gt: 0 } }, orderBy: [{ wins: "desc" }, { poles: "desc" }], take: 10 }),
    db.statLine.findMany({ where: { scope: "TRACK", subjectType: "MANUFACTURER", trackId: track.id, seriesId: series.id, starts: { gt: 0 } }, orderBy: [{ wins: "desc" }, { poles: "desc" }], take: 10 }),
    db.eventAggregate.findMany({ where: { seriesId: series.id, OR: [{ scope: "TRACK", scopeId: track.id }, { scope: "LAYOUT", scopeId: { in: track.layouts.map((l) => l.id) } }] } }),
  ]);
  const periods = [...new Set(allRecords.map((r) => r.period))].filter((p) => p !== "ALL").sort();
  const period = periodParam && periods.includes(periodParam) ? periodParam : "ALL";
  const records = allRecords.filter((r) => r.period === period);
  const winnerOf = new Map(entryStats.filter((e) => e.isWin).map((e) => [e.raceId, e.driverId]));
  const poleOf = new Map(entryStats.filter((e) => e.isPole).map((e) => [e.raceId, e.driverId]));
  const rs = new Map(raceStats.map((r) => [r.raceId, r]));
  const refs = new RefCollector();
  for (const e of entryStats) refs.add("DRIVER", e.driverId);
  for (const r of records) refs.add(r.subjectType, r.subjectId).add("RACE", r.raceId).add("SEASON", r.seasonId);
  for (const l of driverLines) refs.add("DRIVER", l.subjectId);
  for (const l of teamLines) refs.add("TEAM", l.subjectId);
  for (const l of makeLines) refs.add("MANUFACTURER", l.subjectId);
  const ref = await refs.resolve();
  const trackEv = events.find((e) => e.scope === "TRACK");
  const layoutEv = new Map(events.filter((e) => e.scope === "LAYOUT").map((e) => [e.scopeId, e]));
  const closed = track.closedYear && track.closedYear <= u.currentYear ? track.closedYear : null;

  return (
    <>
      <SectionHeading as="h1" kicker={[track.city, track.state].filter(Boolean).join(", ") || "Track"}>{track.name}</SectionHeading>
      {(otherRaces > 0 || !series.isPremier) && (
        <SeriesTabs
          current={series.isPremier ? "cup" : "gn"}
          tabs={[{ value: "cup", label: seriesLabel(premier) }, ...otherSeries.filter((s) => s.slug === GRAND_NATIONAL_SLUG).map((s) => ({ value: "gn", label: seriesLabel(s) }))]}
          href={(v) => `/tracks/${track.slug}${v === "cup" ? "" : `?series=${v}`}`}
        />
      )}
      <div className="grid gap-8 lg:grid-cols-[1fr_19rem]">
        <div className="space-y-8 min-w-0">
          {history ? <EditorialDoc doc={history} /> : <EmptyState title="A track history has not been published yet." />}

          <section>
            <SectionHeading>Configurations</SectionHeading>
            {track.layouts.length === 0 ? (
              <EmptyState title="No track configurations on file." />
            ) : (
              <table className="agate">
                <thead><tr><th>Layout</th><th className="r">Length</th><th>Surface</th><th>Shape</th><th>Banking</th><th>Years</th></tr></thead>
                <tbody>
                  {track.layouts.map((l) => (
                    <tr key={l.id}>
                      <td className="font-semibold">{l.name}</td>
                      <td className="r"><Val v={fmtMiles(l.lengthMiles)} /></td>
                      <td><Val v={l.surface === "UNKNOWN" ? null : humanize(l.surface)} /></td>
                      <td><Val v={l.shape === "UNKNOWN" ? null : humanize(l.shape)} /></td>
                      <td><Val v={l.banking} /></td>
                      <td className="num"><Val v={yearRange(l.validFrom, l.validTo && l.validTo <= u.currentYear ? l.validTo : null)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section>
            <SectionHeading>{series.isPremier ? `Races at ${track.name}` : `${seriesLabel(series)} races at ${track.name}`}</SectionHeading>
            {track.races.length === 0 ? (
              <EmptyState title="No races at this track are on file yet." />
            ) : (
              <table className="agate">
                <thead><tr><th>Year</th><th>Date</th><th>Race</th><th>Layout</th><th>Winner</th><th>Pole</th><th className="r">Cau.</th></tr></thead>
                <tbody>
                  {track.races.map((r) => {
                    const published = r.resultsState === "PUBLISHED" && raceIsPast(r.date, u);
                    const st = rs.get(r.id);
                    return (
                      <tr key={r.id}>
                        <td className="num"><Link className="link" href={seasonPath(series, r.season.year)}>{r.season.year}</Link></td>
                        <td className="whitespace-nowrap"><Val v={formatPartialDate(r.date, r.datePrecision, "short")} /></td>
                        <td>
                          <Link className="link" href={racePath(series, r.season.year, r.slug)}>{r.name}</Link>
                          {st?.isShortened && <span className="ml-2 text-xs display text-warn" title="Shortened">SH</span>}
                          {r.status === "CANCELLED" && raceIsPast(r.date, u) && <span className="ml-2 text-xs display text-red">Cancelled</span>}
                        </td>
                        <td><Val v={r.layout?.name} /></td>
                        <td>{published ? (winnerOf.get(r.id) ? <Ref r={ref("DRIVER", winnerOf.get(r.id))} /> : <Val v={null} />) : ""}</td>
                        <td>{published ? (r.poleNotAwarded ? <span className="text-xs text-ink-3">none</span> : poleOf.get(r.id) ? <Ref r={ref("DRIVER", poleOf.get(r.id))} /> : <Val v={null} />) : ""}</td>
                        <td className="r">{published ? <Val v={st?.cautions ?? null} /> : ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>

          {driverLines.length > 0 && (
            <section>
              <SectionHeading>Drivers at {track.name}</SectionHeading>
              <div className="overflow-x-auto">
                <table className="agate">
                  <thead><tr><th>Driver</th><th className="r">Starts</th><th className="r">Wins</th><th className="r">Poles</th><th className="r">Top 5</th><th className="r">Top 10</th><th className="r">Led</th><th className="r">Avg F</th></tr></thead>
                  <tbody>
                    {driverLines.map((l) => (
                      <tr key={l.key}>
                        <td><Ref r={ref("DRIVER", l.subjectId)} /></td>
                        <td className="r">{l.starts}</td>
                        <td className="r">{l.wins}</td>
                        <td className="r">{l.poles}</td>
                        <td className="r">{l.top5}</td>
                        <td className="r">{l.top10}</td>
                        <td className="r"><Count v={l.lapsLed} known={l.lapsLedKnown} total={l.starts} /></td>
                        <td className="r"><Val v={dec(l.avgFinish, 1)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-ink-3">Top 15 by wins. All configurations of the track combined.</p>
            </section>
          )}

          {(teamLines.length > 0 || makeLines.length > 0) && (
            <section className="grid md:grid-cols-2 gap-6">
              {[["Teams", "TEAM", teamLines], ["Manufacturers", "MANUFACTURER", makeLines]].filter(([, , list]) => (list as unknown[]).length > 0).map(([title, type, list]) => (
                <div key={title as string}>
                  <SectionHeading as="h3">{title as string}</SectionHeading>
                  <table className="agate">
                    <thead><tr><th>{title as string}</th><th className="r">Starts</th><th className="r">Wins</th><th className="r">Poles</th></tr></thead>
                    <tbody>
                      {(list as typeof teamLines).map((l) => (
                        <tr key={l.key}><td><Ref r={ref(type as string, l.subjectId)} /></td><td className="r">{l.starts}</td><td className="r">{l.wins}</td><td className="r">{l.poles}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </section>
          )}

          {allRecords.length > 0 && (
            <section>
              <SectionHeading>Track Records</SectionHeading>
              {periods.length > 0 && (
                <nav className="display text-sm tracking-wider flex flex-wrap gap-3 mb-3">
                  <span className="text-ink-3">Period:</span>
                  {["ALL", ...periods].map((p) => (
                    <Link key={p} className={p === period ? "text-red font-semibold" : "link"} href={`/tracks/${track.slug}?${new URLSearchParams({ ...(p === "ALL" ? {} : { period: p }), ...(series.isPremier ? {} : { series: "gn" }) })}`}>
                      {p === "ALL" ? "All time" : p}
                    </Link>
                  ))}
                </nav>
              )}
              <RecordGroups rows={records.filter((r) => !r.layoutId)} resolve={ref} emptyText="No records for this period." />
              {track.layouts.map((l) => {
                const lr = records.filter((r) => r.layoutId === l.id);
                return lr.length > 0 ? (
                  <div key={l.id} className="mt-6">
                    <h3 className="display text-lg font-semibold tracking-wider mb-2">Speed &amp; time records — {l.name}{l.lengthMiles ? ` (${fmtMiles(l.lengthMiles)})` : ""}</h3>
                    <RecordGroups rows={lr} resolve={ref} />
                  </div>
                ) : null;
              })}
              <p className="mt-3 text-xs text-ink-3">
                Speed and lap-time records are kept separately for each configuration and are never combined. Fastest race laps are
                as recorded in race results and are distinct from the official track record.
              </p>
            </section>
          )}
          {trackTimeline.length > 0 && (
            <section>
              <SectionHeading>Track Timeline</SectionHeading>
              <TimelineList items={trackTimeline} />
            </section>
          )}
          {articles.length > 0 && (
            <section>
              <SectionHeading>From the News Archive</SectionHeading>
              <ArticleHeadlines articles={articles} />
            </section>
          )}
          <PhotoGallery photos={photos.filter((p) => p.role !== "PRIMARY")} />
        </div>
        <div className="space-y-6">
        <ProfilePicture photo={photos.find((p) => p.role === "PRIMARY")} name={track.name} kind="track" size="lg" />
        <FactBox
          title="Track Facts"
          facts={[
            { label: "Location", value: [track.city, track.state, track.country !== "USA" ? track.country : null].filter(Boolean).join(", ") || null },
            { label: "Opened", value: track.openedYear ? String(track.openedYear) : null },
            ...(closed ? [{ label: "Closed", value: String(closed) }] : []),
            ...(track.names.length > 0
              ? [{ label: "Names", value: track.names.map((n) => `${n.name}${yearRange(n.startYear, n.endYear) ? ` (${yearRange(n.startYear, n.endYear)})` : ""}`).join("; ") }]
              : []),
          ]}
        />
        {trackEv && trackEv.races > 0 && <EventBox title="Race Statistics" ev={trackEv} />}
        {track.layouts.length > 1 &&
          track.layouts.map((l) => {
            const ev = layoutEv.get(l.id);
            return ev && ev.races > 0 ? <EventBox key={l.id} title={l.name} ev={ev} /> : null;
          })}
        </div>
      </div>
    </>
  );
}

type Ev = Awaited<ReturnType<typeof db.eventAggregate.findMany>>[number];

function EventBox({ title, ev }: { title: string; ev: Ev }) {
  const ex = (ev.extra ?? {}) as Record<string, number | null>;
  return (
    <FactBox
      title={title}
      facts={[
        { label: "Races on file", value: String(ev.races) },
        { label: "Cautions", value: <Count v={ev.cautions} known={ev.cautionsKnown} total={ev.races} /> },
        { label: "Caution laps", value: <Count v={ev.cautionLaps} known={ev.cautionLapsKnown} total={ev.races} /> },
        { label: "Laps per caution", value: ex.avgLapsPerCaution != null ? Number(ex.avgLapsPerCaution).toFixed(1) : null },
        { label: "Most in a race", value: ex.mostCautionsInRace != null ? `${ex.mostCautionsInRace} cautions` : null },
        { label: "Red flags", value: <Count v={ev.redFlags} known={ev.redFlagsKnown} total={ev.races} /> },
        { label: "Longest red flag", value: ex.longestRedFlagMinutes != null ? `${ex.longestRedFlagMinutes} min` : null },
        { label: "Avg. red flag", value: ex.avgRedFlagMinutes != null ? `${Number(ex.avgRedFlagMinutes).toFixed(0)} min` : null },
        { label: "Lead changes", value: <Count v={ev.leadChanges} known={ev.leadChangesKnown} total={ev.races} /> },
        { label: "Rain-delayed", value: <Count v={ev.delayed} known={ev.weatherKnown} total={ev.races} /> },
        { label: "Shortened", value: <Count v={ev.shortened} known={ev.weatherKnown} total={ev.races} /> },
        { label: "Postponed", value: <Count v={ev.postponed} known={ev.weatherKnown} total={ev.races} /> },
        { label: "Cancelled", value: String(ev.cancelled) },
      ]}
      footer="A + marks a total compiled from incomplete records."
    />
  );
}
