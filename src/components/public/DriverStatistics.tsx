import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Count, dec, pct, pts, Ref } from "@/components/ui/StatBits";
import { Val } from "@/components/ui/Val";
import { db } from "@/lib/db";
import { fmtMoney } from "@/lib/format";
import { RefCollector } from "@/lib/queries/stats";
import { RECORD_BY_KEY } from "@/stats/records";
import { racePath, seasonPath, seriesLabel, standingsPath, type SeriesRef } from "@/lib/series";

type Line = Awaited<ReturnType<typeof db.statLine.findMany>>[number];

/** Columns shared by the career, season and track tables. */
function LineCells({ l }: { l: Line }) {
  return (
    <>
      <td className="r">{l.starts}</td>
      <td className="r">{l.wins}</td>
      <td className="r">{l.poles}</td>
      <td className="r">{l.top5}</td>
      <td className="r">{l.top10}</td>
      <td className="r">{l.dnf}</td>
      <td className="r"><Count v={l.lapsLed} known={l.lapsLedKnown} total={l.starts} unknownWhenNone={l.starts > 0} /></td>
      <td className="r"><Val v={dec(l.avgFinish, 1)} /></td>
    </>
  );
}
const LineHead = () => (
  <>
    <th className="r">Starts</th>
    <th className="r">Wins</th>
    <th className="r">Poles</th>
    <th className="r">Top 5</th>
    <th className="r">Top 10</th>
    <th className="r">DNF</th>
    <th className="r">Led</th>
    <th className="r" title="Average finish">Avg F</th>
  </>
);

/**
 * Statistics on a driver's public profile for ONE series. Every number is
 * read from the engine's derived tables for that series; a driver who raced
 * in two series gets two separate sections, never a combined total.
 */
export async function DriverStatistics({ personId, slug, series, showEmpty = true }: { personId: string; slug: string; series: SeriesRef; showEmpty?: boolean }) {
  const seasonIds = (await db.season.findMany({ where: { seriesId: series.id }, select: { id: true } })).map((s) => s.id);
  const [lines, records, wins, poles, fastestAll] = await Promise.all([
    db.statLine.findMany({ where: { subjectType: "DRIVER", subjectId: personId, seriesId: series.id } }),
    db.recordEntry.findMany({ where: { seriesId: series.id, subjectType: "DRIVER", subjectId: personId, rank: { lte: 3 }, period: "ALL" }, orderBy: [{ rank: "asc" }, { recordKey: "asc" }] }),
    db.entryStat.findMany({ where: { driverId: personId, isWin: true, countsForStats: true, seasonId: { in: seasonIds } }, select: { raceId: true } }),
    db.entryStat.findMany({ where: { driverId: personId, isPole: true, countsForStats: true, seasonId: { in: seasonIds } }, select: { raceId: true } }),
    db.race.findMany({ where: { fastestLapEntry: { driverId: personId }, resultsState: "PUBLISHED", seasonId: { in: seasonIds } }, select: { id: true, fastestLapEntryId: true, fastestLapSpeedMph: true } }),
  ]);
  const label = seriesLabel(series);
  const heading = (t: string) => (series.isPremier ? t : `${label}: ${t}`);
  // Only races the engine counted (published, inside the universe clock, counting for stats).
  const counted = new Set((await db.entryStat.findMany({ where: { entryId: { in: fastestAll.map((f) => f.fastestLapEntryId!) }, countsForStats: true }, select: { raceId: true } })).map((r) => r.raceId));
  const fastest = fastestAll.filter((f) => counted.has(f.id));
  const career = lines.find((l) => l.scope === "CAREER");
  if (!career || career.entries === 0) {
    if (!showEmpty) return null;
    return (
      <section>
        <SectionHeading>{heading("Career Statistics")}</SectionHeading>
        <EmptyState title={`No ${series.isPremier ? "premier-series" : label} results are on file for this driver yet.`} />
      </section>
    );
  }
  const seasonLines = lines.filter((l) => l.scope === "SEASON");
  const trackLines = lines.filter((l) => l.scope === "TRACK" && l.entries > 0);
  const raceIds = [...new Set([...wins, ...poles].map((w) => w.raceId).concat(fastest.map((f) => f.id)))];
  const [seasons, tracks, races] = await Promise.all([
    db.season.findMany({ where: { id: { in: seasonLines.map((l) => l.seasonId!) } }, select: { id: true, year: true } }),
    db.track.findMany({ where: { id: { in: trackLines.map((l) => l.trackId!) } }, select: { id: true, name: true, slug: true } }),
    db.race.findMany({ where: { id: { in: raceIds } }, select: { id: true, name: true, slug: true, date: true, datePrecision: true, season: { select: { year: true } }, track: { select: { name: true, slug: true } } }, orderBy: [{ season: { year: "asc" } }, { sequence: "asc" }] }),
  ]);
  const yearOf = new Map(seasons.map((s) => [s.id, s.year]));
  const trackOf = new Map(tracks.map((t) => [t.id, t]));
  seasonLines.sort((a, b) => (yearOf.get(a.seasonId!) ?? 0) - (yearOf.get(b.seasonId!) ?? 0));
  trackLines.sort((a, b) => b.starts - a.starts || (trackOf.get(a.trackId!)?.name ?? "").localeCompare(trackOf.get(b.trackId!)?.name ?? ""));
  const refs = new RefCollector();
  for (const r of records) refs.add("RACE", r.raceId).add("SEASON", r.seasonId).add("TRACK", r.trackId);
  const ref = await refs.resolve();
  const winSet = new Set(wins.map((w) => w.raceId));
  const poleSet = new Set(poles.map((w) => w.raceId));
  const fastSet = new Map(fastest.map((f) => [f.id, f.fastestLapSpeedMph]));
  const ex = career.extra as { unknown?: { finish?: number; outcome?: number } };

  const raceList = (title: string, set: Set<string> | Map<string, unknown>, extra?: (id: string) => string | null) => {
    const list = races.filter((r) => set.has(r.id));
    return (
      list.length > 0 && (
        <div>
          <h3 className="display font-semibold tracking-wider border-b border-ink mb-1">{title} ({list.length})</h3>
          <ol className="text-sm columns-1 sm:columns-2 gap-6">
            {list.map((r) => (
              <li key={r.id} className="break-inside-avoid">
                <span className="num text-ink-3">{r.season.year}</span>{" "}
                <Link className="link" href={racePath(series, r.season.year, r.slug)}>{r.name}</Link>
                <span className="text-ink-3"> · {r.track.name}{extra?.(r.id) ? ` · ${extra(r.id)}` : ""}</span>
              </li>
            ))}
          </ol>
        </div>
      )
    );
  };

  return (
    <>
      <section>
        <SectionHeading kicker={series.isPremier ? undefined : series.name}>{heading("Career Statistics")}</SectionHeading>
        <div className="grid grid-cols-3 sm:grid-cols-6 border border-ink divide-x divide-rule text-center mb-4">
          {[
            ["Starts", career.starts],
            ["Wins", career.wins],
            ["Poles", career.poles],
            ["Top 5", career.top5],
            ["Top 10", career.top10],
            ["Titles", career.championships],
          ].map(([k, v]) => (
            <div key={k as string} className="py-2">
              <div className="display text-3xl font-bold num"><Val v={v as number | null} /></div>
              <div className="display text-xs tracking-wider text-ink-3">{k}</div>
            </div>
          ))}
        </div>
        <dl className="grid sm:grid-cols-2 gap-x-6 text-sm">
          {[
            ["Win percentage", pct(career.winPct)],
            ["Top-5 percentage", pct(career.top5Pct)],
            ["Average start", dec(career.avgStart, 1)],
            ["Average finish", dec(career.avgFinish, 1)],
            ["Laps led", career.lapsLedKnown < career.starts ? (career.lapsLedKnown ? `${career.lapsLed.toLocaleString("en-US")}+` : null) : career.lapsLed.toLocaleString("en-US")],
            ["Races led", String(career.racesLed)],
            ["DNFs", String(career.dnf)],
            ["Disqualifications", String(career.dq)],
            ["Failed to qualify", String(career.dnq)],
            ["Wins from pole", String(career.winsFromPole)],
            ["Wins from outside top 10", String(career.winsOutsideTop10)],
            ["Fastest race laps", String(career.fastestLaps)],
            ["Weather-shortened wins", String(career.shortenedWins)],
            ["Career earnings", career.prizeMoneyKnown ? `${fmtMoney(career.prizeMoney)}${career.prizeMoneyKnown < career.entries ? "+" : ""}` : null],
            ["Longest win streak", career.longestWinStreak?.toString() ?? null],
            ["Longest top-5 streak", career.longestTop5Streak?.toString() ?? null],
            ["Consecutive starts", career.longestStartStreak?.toString() ?? null],
            ["Best qualifying speed", career.bestQualifyingSpeed ? `${dec(career.bestQualifyingSpeed, 3)} mph` : null],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between border-b border-rule py-0.5">
              <dt className="text-ink-2">{k}</dt>
              <dd className="num"><Val v={v} /></dd>
            </div>
          ))}
        </dl>
        {(ex.unknown?.finish ?? 0) > 0 && <p className="mt-2 text-xs text-ink-3">Finishing position unknown for {ex.unknown!.finish} start(s); averages use known finishes only. A + marks a total from incomplete records.</p>}
      </section>

      {seasonLines.length > 0 && (
        <section>
          <SectionHeading>{heading("Season by Season")}</SectionHeading>
          <div className="overflow-x-auto">
            <table className="agate">
              <thead>
                <tr>
                  <th>Year</th>
                  <LineHead />
                  <th className="r">Points</th>
                  <th className="r">Pos</th>
                  <th className="r">Money</th>
                </tr>
              </thead>
              <tbody>
                {seasonLines.map((l) => {
                  const y = yearOf.get(l.seasonId!);
                  return (
                    <tr key={l.key}>
                      <td><Link className="link" href={seasonPath(series, y!)}>{y}</Link></td>
                      <LineCells l={l} />
                      <td className="r"><Val v={pts(l.points)} /></td>
                      <td className="r">{l.finalPosition ? <Link className="link" href={standingsPath(series, y!)}>{l.finalPosition}</Link> : <Val v={null} />}{l.championships ? <span className="text-gold ml-1" title="Champion">★</span> : null}</td>
                      <td className="r"><Val v={l.prizeMoneyKnown ? fmtMoney(l.prizeMoney) : null} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {trackLines.length > 0 && (
        <section>
          <SectionHeading>{heading("Track by Track")}</SectionHeading>
          <div className="overflow-x-auto">
            <table className="agate">
              <thead>
                <tr>
                  <th>Track</th>
                  <LineHead />
                  <th>Log</th>
                </tr>
              </thead>
              <tbody>
                {trackLines.map((l) => {
                  const t = trackOf.get(l.trackId!);
                  return (
                    <tr key={l.key}>
                      <td>{t ? <Link className="link" href={`/tracks/${t.slug}`}>{t.name}</Link> : "Unknown"}</td>
                      <LineCells l={l} />
                      <td>{t && <Link className="link text-xs display tracking-wider" href={`/drivers/${slug}/tracks/${t.slug}${series.isPremier ? "" : `?series=${series.slug}`}`}>Races →</Link>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {records.length > 0 && (
        <section>
          <SectionHeading>{heading("In the Record Book")}</SectionHeading>
          <ul className="text-sm space-y-1">
            {records.map((r) => (
              <li key={r.id}>
                <span className={`display tracking-wider ${r.rank === 1 ? "text-red" : "text-ink-3"}`}>{r.rank === 1 ? "Record" : `${r.rank}${r.rank === 2 ? "nd" : "rd"}`}</span>{" "}
                {RECORD_BY_KEY.get(r.recordKey)?.title ?? r.recordKey}
                {r.trackId && <> at <Ref r={ref("TRACK", r.trackId)} /></>}: <strong>{r.display}</strong>
                {r.raceId ? <> (<Ref r={ref("RACE", r.raceId)} />)</> : r.seasonId ? <> (<Ref r={ref("SEASON", r.seasonId)} />)</> : null}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(winSet.size > 0 || poleSet.size > 0 || fastSet.size > 0) && (
        <section className="space-y-6">
          <SectionHeading>{heading("Wins, Poles & Fastest Laps")}</SectionHeading>
          {raceList("Wins", winSet)}
          {raceList("Poles", poleSet)}
          {raceList("Fastest race laps", fastSet, (id) => (fastSet.get(id) ? `${dec(fastSet.get(id) as never, 3)} mph` : null))}
        </section>
      )}
    </>
  );
}

