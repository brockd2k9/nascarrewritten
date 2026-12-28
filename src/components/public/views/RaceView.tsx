import { crownJewelRaces } from "@/lib/queries/crown-jewels";
import { CROWN_JEWELS } from "@/stats/crown-jewels";
import Link from "next/link";
import { seriesBase, statKeyPrefix } from "@/lib/series";
import { notFound, permanentRedirect } from "next/navigation";
import { EmptyState } from "@/components/ui/EmptyState";
import { FactBox } from "@/components/ui/FactBox";
import { ArticleHeadlines } from "@/components/public/ArticleHeadlines";
import { EditorialDoc, PhotoGallery } from "@/components/public/EditorialDoc";
import { articlesAbout, photosFor } from "@/lib/queries/editorial";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { DataBadge, pts, Ref } from "@/components/ui/StatBits";
import { Val } from "@/components/ui/Val";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { fmtDecimal, fmtDuration, fmtInt, fmtMiles, fmtMoney, humanize } from "@/lib/format";
import { findRedirect, seriesFor, publishedContent, seriesNameIn } from "@/lib/queries/public";
import { RefCollector } from "@/lib/queries/stats";
import { raceIsPast, visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";
import { formatInterval } from "@/simulation/interval";
import { DATA_CATEGORY_LABELS, STATUS_SHORT, WEATHER_LABELS, type ResultStatus } from "@/lib/validation/results";

type Props = { seriesSlug?: string; params: Promise<{ year: string; slug: string }> };

async function load(yearParam: string, slug: string, seriesSlug?: string) {
  const year = Number(yearParam);
  if (!Number.isInteger(year)) return null;
  const u = await getUniverse();
  const series = await seriesFor(seriesSlug);
  if (!series) return null;
  const race = await db.race.findFirst({
    where: { ...visible.race(u, series.id), slug, season: { ...visible.season(u, series.id), year } },
    include: { season: { select: { id: true, year: true } }, track: true, layout: true },
  });
  return { u, race, year, series };
}

export async function raceMetadata({ params, seriesSlug }: Props) {
  const { year, slug } = await params;
  const r = await load(year, slug, seriesSlug);
  return { title: r?.race ? `${r.race.name} (${year})` : "Race" };
}

type Completeness = Record<string, { status: string; set: boolean; gaps: string[] }>;

export async function RaceView({ params, seriesSlug }: Props) {
  const { year, slug } = await params;
  const loaded = await load(year, slug, seriesSlug);
  if (!loaded) notFound();
  const { u, race, series } = loaded;
  if (!race) {
    const season = await db.season.findFirst({ where: { year: Number(year), seriesId: series.id }, select: { id: true } });
    const redirect = season ? await findRedirect("Race", `${season.id}:${slug}`) : null;
    if (redirect) {
      const target = await db.race.findUnique({ where: { id: redirect.entityId }, select: { slug: true, season: { select: { year: true } } } });
      if (target) permanentRedirect(`${seriesBase(series)}/${target.season.year}/races/${target.slug}`);
    }
    notFound();
  }

  const past = raceIsPast(race.date, u);
  const showResults = past && race.resultsState === "PUBLISHED" && race.status === "COMPLETED";
  const seriesName = seriesNameIn(series, Number(year));
  const [racePhotos, raceArticles] = await Promise.all([photosFor(u, { raceId: race.id }), articlesAbout(u, { raceId: race.id })]);
  const [recap, prev, next, stat, entries, entryStats, cautions, redFlags, delays] = await Promise.all([
    publishedContent(u, { kind: "RACE_RECAP", raceId: race.id }),
    db.race.findFirst({ where: { seasonId: race.seasonId, sequence: { lt: race.sequence } }, orderBy: { sequence: "desc" }, select: { name: true, slug: true } }),
    db.race.findFirst({ where: { seasonId: race.seasonId, sequence: { gt: race.sequence } }, orderBy: { sequence: "asc" }, select: { name: true, slug: true } }),
    past ? db.raceStat.findUnique({ where: { raceId: race.id } }) : null,
    showResults
      ? db.raceEntry.findMany({
          where: { raceId: race.id },
          include: {
            carModel: { select: { name: true } },
            reliefDrivers: { orderBy: { fromLap: "asc" } },
          },
          orderBy: [{ finishPosition: { sort: "asc", nulls: "last" } }, { sortOrder: "asc" }],
        })
      : [],
    showResults ? db.entryStat.findMany({ where: { raceId: race.id } }) : [],
    showResults ? db.caution.findMany({ where: { raceId: race.id }, include: { involved: true }, orderBy: { number: "asc" } }) : [],
    showResults ? db.redFlag.findMany({ where: { raceId: race.id }, orderBy: { number: "asc" } }) : [],
    past ? db.weatherDelay.findMany({ where: { raceId: race.id }, orderBy: { sequence: "asc" } }) : [],
  ]);

  const es = new Map(entryStats.map((s) => [s.entryId, s]));
  const refs = new RefCollector();
  for (const e of entries) {
    refs.add("DRIVER", e.driverId).add("DRIVER", e.substituteForId).add("DRIVER", e.crewChiefId).add("TEAM", e.teamId).add("MANUFACTURER", e.manufacturerId);
    for (const r of e.reliefDrivers) refs.add("DRIVER", r.personId);
  }
  for (const c of cautions) for (const i of c.involved) refs.add("DRIVER", i.personId);
  const ref = await refs.resolve();
  const driverOf = (e: (typeof entries)[number]) => (e.driverId ? ref("DRIVER", e.driverId) : { name: e.recordedDriverName ?? "Unknown", href: null });

  const starters = entries.filter((e) => es.get(e.id)?.isStart);
  const nonStarters = entries.filter((e) => !es.get(e.id)?.isStart);
  const qualifiers = entries.filter((e) => e.qualifyingPosition !== null || e.qualifyingSpeedMph !== null).sort((a, b) => (a.qualifyingPosition ?? 999) - (b.qualifyingPosition ?? 999));
  const leaders = starters.filter((e) => (e.lapsLed ?? 0) > 0).sort((a, b) => (b.lapsLed ?? 0) - (a.lapsLed ?? 0));
  const jewelKey = (await crownJewelRaces()).find((r) => r.id === race.id)?.jewel;
  const jewel = CROWN_JEWELS.find((j) => j.key === jewelKey);
  const ledKnown = starters.every((e) => e.lapsLed !== null);
  const hasPoints = entryStats.some((s) => s.driverPoints !== null);
  const hasMoney = entries.some((e) => e.prizeMoney !== null);
  const winner = stat?.winnerEntryId ? entries.find((e) => e.id === stat.winnerEntryId) : null;
  const pole = stat?.poleEntryId ? entries.find((e) => e.id === stat.poleEntryId) : null;
  const fastest = race.fastestLapEntryId ? entries.find((e) => e.id === race.fastestLapEntryId) : null;
  // Interval behind the winner: laps down from the laps completed; seconds for
  // a lead-lap car when recorded (the runner-up's from the race's margin).
  const winnerLaps = winner?.lapsCompleted ?? null;
  const hasIntervals = winnerLaps !== null && starters.some((e) => e !== winner && e.lapsCompleted !== null);
  const intervalOf = (e: (typeof entries)[number]): string | null => {
    if (e === winner) return "Winner";
    if (winnerLaps === null || e.lapsCompleted === null || e.finishPosition === null || e.lapsCompleted > winnerLaps) return null;
    const down = winnerLaps - e.lapsCompleted;
    const seconds = e.intervalSeconds ?? (e.finishPosition === 2 && race.marginLaps === 0 ? race.marginSeconds : null);
    return formatInterval({ finishPosition: e.finishPosition, behindLaps: down, behindSeconds: seconds === null ? null : Number(seconds) });
  };
  const completeness = (stat?.completeness ?? {}) as Completeness;
  const location = [race.track.city, race.track.state].filter(Boolean).join(", ");
  const statusText = (e: (typeof entries)[number]) => {
    const short = STATUS_SHORT[e.entryOutcome as ResultStatus] ?? humanize(e.entryOutcome);
    return e.finishStatusText && e.entryOutcome !== "FINISHED" ? `${short} — ${e.finishStatusText}` : e.finishStatusText ?? short;
  };

  const weatherFacts =
    past && (race.weatherOutcome || race.weather || race.rain !== null || race.temperatureF !== null || delays.length || race.trackConditions);

  return (
    <>
      <nav className="display text-sm tracking-wider flex justify-between gap-4 mb-2 text-ink-3">
        <span>{prev && <Link className="hover:text-red" href={`${seriesBase(series)}/${year}/races/${prev.slug}`}>← {prev.name}</Link>}</span>
        <Link className="hover:text-red" href={`${seriesBase(series)}/${year}`}>{year} Season</Link>
        <span>{next && <Link className="hover:text-red" href={`${seriesBase(series)}/${year}/races/${next.slug}`}>{next.name} →</Link>}</span>
      </nav>
      <SectionHeading as="h1" kicker={`${seriesName ? `${seriesName} · ` : ""}${race.round ? `Round ${race.round}` : humanize(race.type)} · ${formatPartialDate(race.date, race.datePrecision) ?? "Date unknown"}`}>
        {race.name}
      </SectionHeading>
      <p className="-mt-1 mb-6 display tracking-wider text-ink-2">
        <Link className="link" href={`/tracks/${race.track.slug}`}>{race.track.name}</Link>
        {location && <span className="text-ink-3"> · {location}</span>}
        {jewel && <> · <Link className="font-semibold text-red hover:underline" href={`/crown-jewels/${jewel.slug}`}>Crown Jewel</Link></>}
      </p>

      <div className="grid gap-8 lg:grid-cols-[1fr_19rem]">
        <div className="space-y-8 min-w-0">
          {winner && (
            <p className="border-l-4 border-red pl-3 font-sans text-lg">
              Won by <strong><Ref r={driverOf(winner)} /></strong>
              {winner.teamId && <> for <Ref r={ref("TEAM", winner.teamId)} /></>}
              {race.marginOfVictory && <span className="text-ink-2"> by {race.marginOfVictory}</span>}
              {stat?.isShortened && <span className="text-ink-2"> in a race shortened by {race.shortenedReason ?? "weather"}</span>}.
            </p>
          )}
          {recap && (
            <section>
              <EditorialDoc doc={recap} showHeader headline />
            </section>
          )}

          <section>
            <SectionHeading>Official Results</SectionHeading>
            {!past ? (
              <EmptyState title="This race has not yet been run." />
            ) : race.status === "CANCELLED" ? (
              <EmptyState title="This race was cancelled.">{race.weatherOutcome === "CANCELLED" && "Cancelled because of weather."}</EmptyState>
            ) : !showResults ? (
              <EmptyState title="Official results for this race have not been entered into the archive yet." />
            ) : (
              <div className="overflow-x-auto">
                <table className="agate">
                  <thead>
                    <tr>
                      <th className="r">Fin</th>
                      <th className="r">St</th>
                      <th className="r">#</th>
                      <th>Driver</th>
                      <th>Team</th>
                      <th>Make</th>
                      <th className="r">Laps</th>
                      {hasIntervals && <th className="r" title="Behind the winner: seconds on the lead lap, otherwise laps">Interval</th>}
                      <th className="r">Led</th>
                      <th>Status</th>
                      {hasPoints && <th className="r">Pts</th>}
                      {hasMoney && <th className="r">Money</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {starters.map((e) => {
                      const s = es.get(e.id);
                      return (
                        <tr key={e.id}>
                          <td className="r font-semibold"><Val v={e.finishPosition} /></td>
                          <td className="r"><Val v={e.startPosition} /></td>
                          <td className="r"><Val v={e.carNumber} /></td>
                          <td>
                            <Ref r={driverOf(e)} className="font-semibold" />
                            {s?.isPole && <span className="ml-1 text-xs text-red display" title="Pole position">P</span>}
                            {race.fastestLapEntryId === e.id && <span className="ml-1 text-xs text-red display" title="Fastest race lap">FL</span>}
                            {e.substituteForId && <div className="text-xs text-ink-3">in place of <Ref r={ref("DRIVER", e.substituteForId)} /></div>}
                            {e.reliefDrivers.map((r) => (
                              <div key={r.id} className="text-xs text-ink-3">
                                relieved by <Ref r={ref("DRIVER", r.personId)} />
                                {r.fromLap !== null && ` from lap ${r.fromLap}`}
                                {r.toLap !== null && ` to ${r.toLap}`}
                              </div>
                            ))}
                          </td>
                          <td>{e.teamId ? <Ref r={ref("TEAM", e.teamId)} /> : <Val v={null} />}</td>
                          <td>
                            {e.manufacturerId ? <Ref r={ref("MANUFACTURER", e.manufacturerId)} /> : <Val v={null} />}
                            {e.carModel && <span className="text-ink-3"> {e.carModel.name}</span>}
                          </td>
                          <td className="r"><Val v={fmtInt(e.lapsCompleted)} /></td>
                          {hasIntervals && (
                            <td className={`r whitespace-nowrap${e === winner ? " text-ink-3 text-xs" : ""}`}>
                              <Val v={intervalOf(e)} />
                            </td>
                          )}
                          <td className="r"><Val v={fmtInt(e.lapsLed)} /></td>
                          <td>{statusText(e)}</td>
                          {hasPoints && (
                            <td className="r" title={!e.pointsEligible ? "Not eligible for points" : undefined}>
                              {!e.pointsEligible ? <span className="text-ink-3">n/e</span> : <Val v={pts(s?.driverPoints)} />}
                            </td>
                          )}
                          {hasMoney && <td className="r"><Val v={fmtMoney(e.prizeMoney)} /></td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {hasIntervals && (
                  <p className="mt-2 text-xs text-ink-3">
                    Interval: behind the winner at the finish, in seconds on the lead lap, otherwise in laps. &ldquo;Lead lap&rdquo; = finished on the lead lap; the gap is not recorded.
                  </p>
                )}
                {nonStarters.length > 0 && (
                  <p className="mt-3 text-sm">
                    <span className="display font-semibold tracking-wider text-ink-2">Did not start: </span>
                    {nonStarters.map((e, i) => (
                      <span key={e.id}>
                        {i > 0 && "; "}
                        <Ref r={driverOf(e)} />
                        {e.carNumber && ` (#${e.carNumber})`} — {STATUS_SHORT[e.entryOutcome as ResultStatus] ?? humanize(e.entryOutcome)}
                        {e.finishStatusText && `, ${e.finishStatusText}`}
                      </span>
                    ))}
                  </p>
                )}
                {hasPoints && (
                  <p className="mt-2 text-xs text-ink-3">
                    Points are calculated by the archive from the season&apos;s points system. n/e = not eligible for points.
                  </p>
                )}
              </div>
            )}
          </section>

          {showResults && qualifiers.length > 0 && (
            <section>
              <SectionHeading>Qualifying</SectionHeading>
              {race.poleNotAwarded && <p className="text-sm mb-2 text-ink-2">No pole position was awarded for this race.</p>}
              <table className="agate">
                <thead>
                  <tr>
                    <th className="r">Pos</th>
                    <th className="r">#</th>
                    <th>Driver</th>
                    <th className="r">Speed</th>
                    <th className="r">Time</th>
                    <th>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {qualifiers.map((e) => (
                    <tr key={e.id}>
                      <td className="r"><Val v={e.qualifyingPosition} /></td>
                      <td className="r"><Val v={e.carNumber} /></td>
                      <td><Ref r={driverOf(e)} />{pole?.id === e.id && <span className="ml-1 text-xs text-red display">Pole</span>}</td>
                      <td className="r"><Val v={e.qualifyingSpeedMph ? `${fmtDecimal(e.qualifyingSpeedMph)} mph` : null} /></td>
                      <td className="r"><Val v={e.qualifyingTimeSec ? `${fmtDecimal(e.qualifyingTimeSec)}s` : null} /></td>
                      <td className="text-ink-2">{e.qualifyingNote ?? (e.entryOutcome === "DID_NOT_QUALIFY" ? "Did not qualify" : "")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {showResults && (
            <section>
              <SectionHeading>Lap Leaders</SectionHeading>
              {leaders.length === 0 ? (
                <EmptyState title="Laps led have not been recorded for this race." />
              ) : (
                <>
                  <table className="agate">
                    <thead>
                      <tr>
                        <th>Driver</th>
                        <th className="r">Laps led</th>
                        <th className="r">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leaders.map((e) => (
                        <tr key={e.id}>
                          <td><Ref r={driverOf(e)} /></td>
                          <td className="r">{fmtInt(e.lapsLed)}</td>
                          <td className="r"><Val v={race.actualLaps ? `${(((e.lapsLed ?? 0) / race.actualLaps) * 100).toFixed(1)}%` : null} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-2 text-xs text-ink-3">
                    {stat?.leadChanges !== null && stat?.leadChanges !== undefined ? `${stat.leadChanges} lead changes` : "Lead changes unknown"}
                    {stat?.leaders !== null && stat?.leaders !== undefined ? ` among ${stat.leaders} leader${stat.leaders === 1 ? "" : "s"}.` : "."}
                    {!ledKnown && " Laps led are not known for every driver."}
                  </p>
                </>
              )}
            </section>
          )}

          {showResults && (cautions.length > 0 || stat?.cautions !== null) && (
            <section>
              <SectionHeading>Cautions</SectionHeading>
              <p className="text-sm mb-2">
                <Val v={stat?.cautions !== null && stat?.cautions !== undefined ? `${stat.cautions} caution${stat.cautions === 1 ? "" : "s"}` : null} />
                {stat?.cautionLaps !== null && stat?.cautionLaps !== undefined && ` for ${stat.cautionLaps} laps`}
                {stat?.cautions !== null && stat?.cautions !== undefined && cautions.length < stat.cautions && cautions.length > 0 && (
                  <span className="text-ink-3"> ({cautions.length} itemised below)</span>
                )}
              </p>
              {cautions.length > 0 && (
                <table className="agate">
                  <thead>
                    <tr>
                      <th className="r">No.</th>
                      <th className="r">Laps</th>
                      <th className="r">Count</th>
                      <th>Reason</th>
                      <th>Involved</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cautions.map((c) => (
                      <tr key={c.id}>
                        <td className="r">{c.number}</td>
                        <td className="r"><Val v={c.startLap !== null ? `${c.startLap}–${c.greenLap ?? "?"}` : null} /></td>
                        <td className="r"><Val v={c.laps} /></td>
                        <td><Val v={c.reason} /></td>
                        <td>
                          {c.involved.map((i, k) => (
                            <span key={i.personId}>{k > 0 && ", "}<Ref r={ref("DRIVER", i.personId)} /></span>
                          ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {showResults && redFlags.length > 0 && (
            <section>
              <SectionHeading>Red Flags</SectionHeading>
              <table className="agate">
                <thead>
                  <tr>
                    <th className="r">No.</th>
                    <th className="r">Lap</th>
                    <th className="r">Duration</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {redFlags.map((f) => (
                    <tr key={f.id}>
                      <td className="r">{f.number}</td>
                      <td className="r"><Val v={f.lap} /></td>
                      <td className="r"><Val v={f.durationMinutes !== null ? `${f.durationMinutes} min` : null} /></td>
                      <td><Val v={f.reason} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-ink-3">Red-flag stoppages are recorded separately and are not counted as caution laps.</p>
            </section>
          )}

          {weatherFacts && (
            <section>
              <SectionHeading>Weather</SectionHeading>
              <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
                <div><dt className="display text-xs text-ink-3 tracking-wider inline">Outcome: </dt><dd className="inline"><Val v={race.weatherOutcome ? WEATHER_LABELS[race.weatherOutcome] : null} /></dd></div>
                <div><dt className="display text-xs text-ink-3 tracking-wider inline">Conditions: </dt><dd className="inline"><Val v={race.weather} /></dd></div>
                <div><dt className="display text-xs text-ink-3 tracking-wider inline">Rain: </dt><dd className="inline"><Val v={race.rain === null ? null : race.rain ? "Yes" : "No"} /></dd></div>
                <div><dt className="display text-xs text-ink-3 tracking-wider inline">Temperature: </dt><dd className="inline"><Val v={race.temperatureF !== null ? `${race.temperatureF}°F` : null} /></dd></div>
                {race.trackConditions && <div className="sm:col-span-2"><dt className="display text-xs text-ink-3 tracking-wider inline">Track: </dt><dd className="inline">{race.trackConditions}</dd></div>}
                {race.originalDate && <div className="sm:col-span-2"><dt className="display text-xs text-ink-3 tracking-wider inline">Originally scheduled: </dt><dd className="inline">{formatPartialDate(race.originalDate, "DAY")}</dd></div>}
              </dl>
              {delays.length > 0 && (
                <ul className="mt-2 text-sm list-disc pl-5">
                  {delays.map((d) => (
                    <li key={d.id}>
                      Delay {d.sequence}
                      {d.lap !== null && (d.lap === 0 ? " before the start" : ` on lap ${d.lap}`)}
                      {d.durationMinutes !== null && `, ${fmtDuration(d.durationMinutes * 60)}`}
                      {d.reason && ` — ${d.reason}`}
                    </li>
                  ))}
                </ul>
              )}
              {race.weatherNotes && <p className="mt-2 text-sm font-sans">{race.weatherNotes}</p>}
            </section>
          )}

          {showResults && Object.keys(completeness).length > 0 && (
            <section>
              <SectionHeading as="h3">About This Record</SectionHeading>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {Object.entries(completeness).map(([cat, c]) => (
                  <li key={cat} className="flex items-center gap-1">
                    <span className="text-ink-2">{DATA_CATEGORY_LABELS[cat as keyof typeof DATA_CATEGORY_LABELS] ?? humanize(cat)}</span>
                    <DataBadge status={c.status} title={c.gaps.join("; ") || undefined} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {raceArticles.length > 0 && (
            <section>
              <SectionHeading>From the News Archive</SectionHeading>
              <ArticleHeadlines articles={raceArticles} />
            </section>
          )}
          <PhotoGallery photos={racePhotos} />
        </div>

        <FactBox
          title="Race Facts"
          facts={[
            { label: "Date", value: formatPartialDate(race.date, race.datePrecision) },
            { label: "Track", value: race.layout ? `${race.track.name} (${race.layout.name})` : race.track.name },
            { label: "Track length", value: fmtMiles(race.layout?.lengthMiles) },
            { label: "Surface", value: race.layout && race.layout.surface !== "UNKNOWN" ? humanize(race.layout.surface) : null },
            { label: "Scheduled", value: race.scheduledLaps ? `${fmtInt(race.scheduledLaps)} laps${race.scheduledDistanceMiles ? `, ${fmtMiles(race.scheduledDistanceMiles)}` : ""}` : fmtMiles(race.scheduledDistanceMiles) },
            ...(past && race.status !== "CANCELLED"
              ? [
                  { label: "Completed", value: race.actualLaps !== null ? `${fmtInt(race.actualLaps)} laps${race.actualDistanceMiles ? `, ${fmtMiles(race.actualDistanceMiles)}` : ""}` : null },
                  ...(stat?.isShortened ? [{ label: "Shortened", value: race.shortenedReason ?? "Yes" }] : []),
                  ...(showResults
                    ? [
                        { label: "Winner", value: winner ? <Ref r={driverOf(winner)} /> : null },
                        { label: "Pole", value: race.poleNotAwarded ? "Not awarded" : pole ? <Ref r={driverOf(pole)} /> : null },
                        {
                          label: "Fastest lap",
                          value: fastest ? (
                            <>
                              <Ref r={driverOf(fastest)} />
                              {race.fastestLapSpeedMph && `, ${fmtDecimal(race.fastestLapSpeedMph)} mph`}
                              {race.fastestLapNumber && ` (lap ${race.fastestLapNumber})`}
                            </>
                          ) : null,
                        },
                        { label: "Starters", value: stat ? String(stat.starters) : null },
                      ]
                    : []),
                  { label: "Cautions", value: stat?.cautions !== null && stat?.cautions !== undefined ? `${stat.cautions}${stat.cautionLaps !== null ? ` for ${stat.cautionLaps} laps` : ""}` : null },
                  { label: "Red flags", value: stat?.redFlags !== null && stat?.redFlags !== undefined ? String(stat.redFlags) : null },
                  { label: "Lead changes", value: stat?.leadChanges !== null && stat?.leadChanges !== undefined ? `${stat.leadChanges}${stat.leaders !== null ? ` among ${stat.leaders} drivers` : ""}` : null },
                  { label: "Margin", value: race.marginOfVictory },
                  { label: "Avg. speed", value: race.averageSpeedMph ? `${fmtDecimal(race.averageSpeedMph)} mph` : null },
                  { label: "Time of race", value: fmtDuration(race.durationSeconds) },
                  { label: "Attendance", value: fmtInt(race.attendance) },
                  { label: "Purse", value: fmtMoney(race.totalPurse) },
                ]
              : []),
          ]}
        />
      </div>
    </>
  );
}
