import Link from "next/link";
import { seriesBase, statKeyPrefix } from "@/lib/series";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/ui/EmptyState";
import { FactBox } from "@/components/ui/FactBox";
import { ArticleHeadlines } from "@/components/public/ArticleHeadlines";
import { EditorialDoc, PhotoGallery } from "@/components/public/EditorialDoc";
import { TimelineList } from "@/components/public/TimelineList";
import { loadTimeline } from "@/editorial/timeline";
import { articlesInYear, photosFor } from "@/lib/queries/editorial";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Count, pts, Ref } from "@/components/ui/StatBits";
import { Val } from "@/components/ui/Val";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { fmtInt, humanize } from "@/lib/format";
import { seriesFor, publishedContent, seriesNameIn } from "@/lib/queries/public";
import { RefCollector, standingsAfter, standingsSubject } from "@/lib/queries/stats";
import { raceIsPast, visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";
import { crownJewelRaces } from "@/lib/queries/crown-jewels";
import { RECORD_DEFS } from "@/stats/records";

type Props = { seriesSlug?: string; params: Promise<{ year: string }> };

export async function seasonMetadata({ params, seriesSlug }: Props) {
  const { year } = await params;
  return { title: seriesSlug ? `${year} Grand National Season` : `${year} Season` };
}

export async function SeasonView({ params, seriesSlug }: Props) {
  const { year: yearParam } = await params;
  const year = Number(yearParam);
  if (!Number.isInteger(year)) notFound();
  const u = await getUniverse();
  const series = await seriesFor(seriesSlug);
  if (!series) notFound();
  const season = await db.season.findFirst({
    where: { ...visible.season(u, series.id), year },
    include: {
      driverPointsSystem: { select: { name: true } },
      ownerPointsSystem: { select: { name: true } },
      races: {
        orderBy: { sequence: "asc" },
        include: {
          track: { select: { name: true, slug: true } },
          layout: { select: { lengthMiles: true, surface: true } },
        },
      },
    },
  });
  if (!season) notFound();

  const [plan, summary, prev, next, raceStats, entryStats, standings, leadersLines, events, records] = await Promise.all([
    db.seasonPlan.findUnique({ where: { year }, select: { completedAt: true } }),
    publishedContent(u, { kind: "SEASON_SUMMARY", seasonId: season.id }),
    db.season.findFirst({ where: { ...visible.season(u, series.id), year: { lt: year } }, orderBy: { year: "desc" }, select: { year: true } }),
    db.season.findFirst({ where: { ...visible.season(u, series.id), year: { gt: year } }, orderBy: { year: "asc" }, select: { year: true } }),
    db.raceStat.findMany({ where: { seasonId: season.id } }),
    db.entryStat.findMany({ where: { seasonId: season.id, OR: [{ isWin: true }, { isPole: true }] }, select: { entryId: true, raceId: true, driverId: true, isWin: true, isPole: true } }),
    standingsAfter(season.id, "DRIVER"),
    db.statLine.findMany({ where: { scope: "SEASON", subjectType: "DRIVER", seasonId: season.id, starts: { gt: 0 } } }),
    db.eventAggregate.findUnique({ where: { key: `${statKeyPrefix(series)}SEASON|${season.id}` } }),
    db.recordEntry.findMany({ where: { seasonId: season.id, rank: 1, trackId: null, layoutId: null, period: "ALL" }, orderBy: { recordKey: "asc" } }),
  ]);
  const rs = new Map(raceStats.map((s) => [s.raceId, s]));
  const winnerOf = new Map(entryStats.filter((e) => e.isWin).map((e) => [e.raceId, e.driverId]));
  const poleOf = new Map(entryStats.filter((e) => e.isPole).map((e) => [e.raceId, e.driverId]));
  const entryDriver = new Map(entryStats.map((e) => [e.entryId, e.driverId]));
  const refs = new RefCollector();
  for (const e of entryStats) refs.add("DRIVER", e.driverId);
  const top = standings.rows.slice(0, 10);
  for (const r of top) {
    const s = standingsSubject(r);
    refs.add(s.type, s.id);
  }
  const byWins = [...leadersLines].sort((a, b) => b.wins - a.wins).filter((l) => l.wins > 0).slice(0, 5);
  const byPoles = [...leadersLines].sort((a, b) => b.poles - a.poles).filter((l) => l.poles > 0).slice(0, 5);
  const byLed = [...leadersLines].sort((a, b) => b.lapsLed - a.lapsLed).filter((l) => l.lapsLed > 0).slice(0, 5);
  for (const l of [...byWins, ...byPoles, ...byLed]) refs.add("DRIVER", l.subjectId);
  for (const r of records) refs.add(r.subjectType, r.subjectId).add("RACE", r.raceId);
  const ref = await refs.resolve();

  const pointsRaces = season.races.filter((r) => r.countsForPoints);
  const final = standings.rows.length > 0 && season.status === "COMPLETE" && standings.rounds.at(-1)?.isFinal;
  const champions = final ? standings.rows.filter((r) => r.position === 1) : [];
  const ev = events;
  const ex = (ev?.extra ?? {}) as Record<string, number | null>;

  const leaderList = (title: string, list: typeof leadersLines, f: (l: (typeof leadersLines)[number]) => number) =>
    list.length > 0 && (
      <div>
        <h3 className="display font-semibold tracking-wider text-sm border-b border-ink mb-1">{title}</h3>
        <ol className="text-sm">
          {list.map((l) => (
            <li key={l.key} className="flex justify-between gap-2">
              <Ref r={ref("DRIVER", l.subjectId)} />
              <span className="num">{f(l)}</span>
            </li>
          ))}
        </ol>
      </div>
    );

  const [seasonTimeline, seasonArticles, seasonPhotos] = await Promise.all([
    loadTimeline(u, { yearFrom: year, yearTo: year, detail: 3 }),
    articlesInYear(u, year),
    photosFor(u, { seasonId: season.id }),
  ]);

  const jewels = new Set((await crownJewelRaces()).map((r) => r.id));
  return (
    <>
      <nav className="display text-sm tracking-wider flex justify-between mb-2 text-ink-3">
        <span>{prev && <Link className="hover:text-red" href={`${seriesBase(series)}/${prev.year}`}>← {prev.year}</Link>}</span>
        <span>{next && <Link className="hover:text-red" href={`${seriesBase(series)}/${next.year}`}>{next.year} →</Link>}</span>
      </nav>
      <SectionHeading as="h1" kicker={seriesNameIn(series, year) ?? undefined}>
        {year} Season
      </SectionHeading>
      {!plan?.completedAt && (
        <p className="-mt-2 mb-4 text-sm text-ink-3" data-testid="season-compiling">
          The complete record of this season is still being compiled.
        </p>
      )}
      {champions.length > 0 && (
        <p className="-mt-1 mb-6 font-sans text-lg border-l-4 border-red pl-3">
          {champions.length > 1 ? "Championship undecided: " : "Champion: "}
          {champions.map((c, i) => (
            <span key={c.id}>{i > 0 && " and "}<strong><Ref r={ref("DRIVER", c.driverId)} /></strong></span>
          ))}
          {champions.length > 1 && " are tied after all tiebreakers; the title awaits a ruling."}
          {champions[0]?.tiebreak && champions.length === 1 && standings.rows[1]?.points.equals(champions[0].points) && (
            <span className="text-ink-2 text-base"> — {champions[0].tiebreak}</span>
          )}
        </p>
      )}

      <div className="grid gap-8 lg:grid-cols-[1fr_18rem]">
        <div className="space-y-8 min-w-0">
          {summary ? (
            <section>
              <EditorialDoc doc={summary} />
            </section>
          ) : null}

          <section>
            <SectionHeading>Schedule &amp; Results</SectionHeading>
            {season.races.length === 0 ? (
              <EmptyState title={`No races of the ${year} season have been entered yet.`} />
            ) : (
              <div className="overflow-x-auto">
                <table className="agate">
                  <thead>
                    <tr>
                      <th className="r">Rd.</th>
                      <th>Date</th>
                      <th>Race</th>
                      <th>Track</th>
                      <th>Winner</th>
                      <th>Pole</th>
                      <th className="r">Laps</th>
                      <th className="r" title="Cautions">Cau.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {season.races.map((r) => {
                      const s = rs.get(r.id);
                      const past = raceIsPast(r.date, u);
                      const published = r.resultsState === "PUBLISHED" && past;
                      return (
                        <tr key={r.id}>
                          <td className="r">{r.round ?? <span className="text-ink-3 text-xs display">NP</span>}</td>
                          <td className="whitespace-nowrap"><Val v={formatPartialDate(r.date, r.datePrecision, "short")} /></td>
                          <td>
                            <Link className="link" href={`${seriesBase(series)}/${year}/races/${r.slug}`}>{r.name}</Link>
                            {jewels.has(r.id) && <span className="ml-2 text-xs display text-red" title="Crown jewel race">CJ</span>}
                            {r.status !== "COMPLETED" && past && <span className="ml-2 text-xs display text-red">{humanize(r.status)}</span>}
                            {s?.isShortened && <span className="ml-2 text-xs display text-warn" title="Shortened">SH</span>}
                            {s?.isDelayed && <span className="ml-1 text-xs display text-warn" title="Delayed">DL</span>}
                          </td>
                          <td><Link className="link" href={`/tracks/${r.track.slug}`}>{r.track.name}</Link></td>
                          <td>{published ? (winnerOf.get(r.id) ? <Ref r={ref("DRIVER", winnerOf.get(r.id))} /> : <Val v={null} />) : ""}</td>
                          <td>{published ? (r.poleNotAwarded ? <span className="text-ink-3 text-xs">none</span> : poleOf.get(r.id) ? <Ref r={ref("DRIVER", poleOf.get(r.id))} /> : s?.poleEntryId && entryDriver.get(s.poleEntryId) ? <Ref r={ref("DRIVER", entryDriver.get(s.poleEntryId))} /> : <Val v={null} />) : ""}</td>
                          <td className="r"><Val v={fmtInt(r.actualLaps ?? r.scheduledLaps)} /></td>
                          <td className="r">{published ? <Val v={s?.cautions ?? null} /> : ""}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-2 text-xs text-ink-3">NP = non-points event. CJ = crown jewel race. SH = shortened. DL = delayed. — = not known. Winners and poles appear once a race&apos;s official results are published in the archive.</p>
          </section>

          <section>
            <SectionHeading action={standings.rows.length > 0 ? <Link className="link display text-sm tracking-wider" href={`${seriesBase(series)}/${year}/standings`}>Full standings →</Link> : undefined}>
              {final ? "Final Standings" : "Point Standings"}
            </SectionHeading>
            {top.length === 0 ? (
              <EmptyState title="No standings can be calculated yet." >Standings are calculated from published race results and the season&apos;s points system.</EmptyState>
            ) : (
              <>
                {!final && <p className="text-sm text-ink-2 mb-2">After round {standings.round}.</p>}
                <table className="agate">
                  <thead>
                    <tr>
                      <th className="r">Pos</th>
                      <th>Driver</th>
                      <th className="r">Points</th>
                      <th className="r">Behind</th>
                      <th className="r">Starts</th>
                      <th className="r">Wins</th>
                      <th className="r">Top 5</th>
                      <th className="r">Top 10</th>
                    </tr>
                  </thead>
                  <tbody>
                    {top.map((r) => {
                      const s = standingsSubject(r);
                      return (
                        <tr key={r.id}>
                          <td className="r">{r.tied ? `T${r.position}` : r.position}</td>
                          <td><Ref r={ref(s.type, s.id)} /></td>
                          <td className="r font-semibold">{pts(r.points)}{r.unknownPointsRaces > 0 && <sup className="text-ink-3" title={`Points unknown for ${r.unknownPointsRaces} races`}>†</sup>}</td>
                          <td className="r">{Number(r.behind) === 0 ? "—" : `−${pts(r.behind)}`}</td>
                          <td className="r">{r.starts}</td>
                          <td className="r">{r.wins}</td>
                          <td className="r">{r.top5}</td>
                          <td className="r">{r.top10}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            )}
          </section>

          {(byWins.length > 0 || byPoles.length > 0 || byLed.length > 0) && (
            <section>
              <SectionHeading>Season Leaders</SectionHeading>
              <div className="grid sm:grid-cols-3 gap-6">
                {leaderList("Wins", byWins, (l) => l.wins)}
                {leaderList("Poles", byPoles, (l) => l.poles)}
                {leaderList("Laps led", byLed, (l) => l.lapsLed)}
              </div>
            </section>
          )}

          {records.length > 0 && (
            <section>
              <SectionHeading>Records Set This Season</SectionHeading>
              <ul className="text-sm space-y-1">
                {RECORD_DEFS.filter((d) => records.some((r) => r.recordKey === d.key)).map((d) => {
                  const holders = records.filter((r) => r.recordKey === d.key);
                  return (
                    <li key={d.key}>
                      <span className="display tracking-wider text-ink-2">{d.title}: </span>
                      <strong>{holders[0]!.display}</strong> —{" "}
                      {holders.map((r, i) => (
                        <span key={r.id}>
                          {i > 0 && ", "}
                          <Ref r={ref(r.subjectType, r.subjectId)} />
                          {r.raceId && r.subjectType !== "RACE" && <> (<Ref r={ref("RACE", r.raceId)} />)</>}
                        </span>
                      ))}
                      {holders.length > 1 && <span className="text-ink-3"> (tied)</span>}
                    </li>
                  );
                })}
              </ul>
              <p className="mt-1 text-xs text-ink-3"><Link className="link" href="/records">See the record book</Link>.</p>
            </section>
          )}

          {seasonTimeline.length > 0 && (
            <section>
              <SectionHeading>The Season in Brief</SectionHeading>
              <TimelineList items={seasonTimeline} groupByYear={false} />
            </section>
          )}
          {seasonArticles.length > 0 && (
            <section>
              <SectionHeading>From the {year} News Archive</SectionHeading>
              <ArticleHeadlines articles={seasonArticles} />
            </section>
          )}
          <PhotoGallery photos={seasonPhotos} />
        </div>

        <div className="space-y-6">
          <FactBox
            title={`${year} Facts`}
            facts={[
              { label: "Series", value: seriesNameIn(series, year) },
              { label: "Points races", value: fmtInt(season.scheduledRaceCount) },
              { label: "Races on file", value: `${fmtInt(pointsRaces.length)} points, ${fmtInt(season.races.length - pointsRaces.length)} other` },
              { label: "Points system", value: season.driverPointsSystem?.name ?? null },
              ...(season.ownerPointsSystem ? [{ label: "Owner points", value: season.ownerPointsSystem.name }] : []),
            ]}
          />
          {ev && ev.races > 0 && (
            <FactBox
              title="Race Statistics"
              facts={[
                { label: "Races with results", value: String(ev.races) },
                { label: "Cautions", value: <Count v={ev.cautions} known={ev.cautionsKnown} total={ev.races} /> },
                { label: "Caution laps", value: <Count v={ev.cautionLaps} known={ev.cautionLapsKnown} total={ev.races} /> },
                { label: "Red flags", value: <Count v={ev.redFlags} known={ev.redFlagsKnown} total={ev.races} /> },
                { label: "Lead changes", value: <Count v={ev.leadChanges} known={ev.leadChangesKnown} total={ev.races} /> },
                { label: "Most cautions", value: ex.mostCautionsInRace != null ? String(ex.mostCautionsInRace) : null },
                { label: "Delayed", value: <Count v={ev.delayed} known={ev.weatherKnown} total={ev.races} /> },
                { label: "Shortened", value: <Count v={ev.shortened} known={ev.weatherKnown} total={ev.races} /> },
                { label: "Postponed", value: <Count v={ev.postponed} known={ev.weatherKnown} total={ev.races} /> },
                { label: "Cancelled", value: String(ev.cancelled) },
              ]}
              footer="A + marks a total compiled from incomplete records."
            />
          )}
        </div>
      </div>
    </>
  );
}
