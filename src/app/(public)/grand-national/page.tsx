import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Ref } from "@/components/ui/StatBits";
import { Val } from "@/components/ui/Val";
import { db } from "@/lib/db";
import { fmtInt, humanize } from "@/lib/format";
import { getSeriesBySlug, getPremierSeries } from "@/lib/queries/public";
import { RefCollector, standingsAfter, standingsSubject } from "@/lib/queries/stats";
import { raceIsPast, visible } from "@/lib/queries/visibility";
import { GRAND_NATIONAL_SLUG, racePath, seasonPath, standingsPath } from "@/lib/series";
import { classifyTrack, TRACK_CLASS_LABEL } from "@/lib/track-class";
import { getUniverse } from "@/lib/universe";

export const metadata = { title: "NASCAR Grand National Series" };

type Props = { searchParams: Promise<{ year?: string }> };

/**
 * The Grand National Series landing page: overview, seasons, the chosen
 * season's schedule and winners, champions and links into its own records.
 * Everything here is Grand National only; nothing is added to Cup figures.
 */
export default async function GrandNationalPage({ searchParams }: Props) {
  const u = await getUniverse();
  const [series, cup] = await Promise.all([getSeriesBySlug(GRAND_NATIONAL_SLUG), getPremierSeries()]);
  if (!cup) notFound();
  if (!series)
    return (
      <>
        <SectionHeading as="h1" kicker="Saturday national series · from 1987">NASCAR Grand National Series</SectionHeading>
        <EmptyState title="The Grand National Series is not in the archive yet." />
      </>
    );
  const seasons = await db.season.findMany({
    where: visible.season(u, series.id),
    orderBy: { year: "desc" },
    select: { id: true, year: true, status: true, scheduledRaceCount: true, _count: { select: { races: { where: { countsForPoints: true } } } } },
  });
  const { year: yp } = await searchParams;
  const chosen = seasons.find((s) => String(s.year) === yp) ?? seasons.find((s) => s.year < u.currentYear) ?? seasons[0];

  const races = chosen
    ? await db.race.findMany({
        where: { seasonId: chosen.id },
        orderBy: { sequence: "asc" },
        select: {
          id: true, slug: true, name: true, date: true, round: true, status: true, resultsState: true, scheduledLaps: true,
          track: { select: { name: true, slug: true } },
          layout: { select: { lengthMiles: true, shape: true } },
          weekend: { select: { races: { where: { season: { seriesId: cup.id } }, select: { slug: true, name: true, season: { select: { year: true } } } } } },
        },
      })
    : [];
  const wins = chosen ? await db.entryStat.findMany({ where: { seasonId: chosen.id, isWin: true }, select: { raceId: true, driverId: true } }) : [];
  const winnerOf = new Map(wins.map((w) => [w.raceId, w.driverId]));

  // Champions: the final standings leader of each completed season, never a guess.
  const finals = await Promise.all(
    seasons.filter((s) => s.status === "COMPLETE").map(async (s) => ({ year: s.year, driver: (await standingsAfter(s.id, "DRIVER")).rows[0], owner: (await standingsAfter(s.id, "OWNER")).rows[0] })),
  );
  const refs = new RefCollector();
  for (const w of wins) refs.add("DRIVER", w.driverId);
  for (const f of finals) {
    if (f.driver) refs.add("DRIVER", f.driver.driverId);
    if (f.owner) {
      const s = standingsSubject(f.owner);
      refs.add(s.type, s.id);
    }
  }
  const ref = await refs.resolve();
  const short = races.filter((r) => classifyTrack(r.layout) === "SHORT_TRACK").length;
  const shared = races.filter((r) => r.weekend?.races.length).length;

  return (
    <>
      <SectionHeading as="h1" kicker="Saturday national series · from 1987">
        NASCAR Grand National Series
      </SectionHeading>
      <div className="mb-6 max-w-3xl space-y-2 text-sm leading-relaxed text-ink-2">
        <p>
          NASCAR&apos;s second national series runs its own championship of 26 races a season, on Saturdays and mostly on short tracks. Many weekends it shares a track with
          the Cup Series, which races the next day. Those are two separate races, with separate entries.
        </p>
        <p>
          Grand National results, standings, records and statistics are kept apart from Cup figures everywhere in the archive. A driver who runs both series has a separate
          record in each.
        </p>
      </div>

      {seasons.length === 0 ? (
        <EmptyState title="No Grand National seasons are in the archive yet." />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[2fr_1fr]">
          <section>
            <nav aria-label="Grand National seasons" className="mb-3 flex flex-wrap gap-x-4 gap-y-1 border-b-2 border-ink pb-2 display text-sm tracking-wider" data-testid="gn-season-selector">
              {[...seasons].reverse().map((s) => (
                <Link key={s.id} href={`/grand-national?year=${s.year}`} className={s.id === chosen?.id ? "text-red font-bold" : "hover:text-red"} aria-current={s.id === chosen?.id ? "page" : undefined}>
                  {s.year}
                </Link>
              ))}
            </nav>
            {chosen && (
              <>
                <SectionHeading action={<span className="display text-sm tracking-wider"><Link className="link" href={seasonPath(series, chosen.year)}>Season</Link> · <Link className="link" href={standingsPath(series, chosen.year)}>Standings</Link></span>}>
                  {`${chosen.year} Schedule`}
                </SectionHeading>
                <p className="mb-2 text-xs text-ink-3">
                  {fmtInt(chosen._count.races)} points races · {short} on short tracks · {shared} on shared weekends with the Cup Series · {races.length - shared} standalone ·{" "}
                  {chosen.year === u.currentYear ? "Upcoming" : humanize(chosen.status)}
                </p>
                <table className="agate" data-testid="gn-schedule">
                  <thead>
                    <tr><th className="r">Rd</th><th>Date</th><th>Race</th><th>Track</th><th>Class</th><th className="r">Laps</th><th>Weekend</th><th>Winner</th></tr>
                  </thead>
                  <tbody>
                    {races.map((r) => {
                      const cupRace = r.weekend?.races[0];
                      const published = raceIsPast(r.date, u) && r.resultsState === "PUBLISHED";
                      return (
                        <tr key={r.id}>
                          <td className="r">{r.round ?? "—"}</td>
                          <td className="whitespace-nowrap">{r.date ? r.date.toISOString().slice(5, 10).replace("-", "/") : <Val v={null} />}</td>
                          <td><Link className="link" href={racePath(series, chosen.year, r.slug)}>{r.name}</Link></td>
                          <td><Link className="link" href={`/tracks/${r.track.slug}?series=gn`}>{r.track.name}</Link></td>
                          <td className="text-xs">{TRACK_CLASS_LABEL[classifyTrack(r.layout)]}</td>
                          <td className="r"><Val v={fmtInt(r.scheduledLaps)} /></td>
                          <td className="text-xs">{cupRace ? <>Cup next day: <Link className="link" href={racePath(cup, cupRace.season.year, cupRace.slug)}>{cupRace.name}</Link></> : "Standalone"}</td>
                          <td>{published ? (winnerOf.get(r.id) ? <Ref r={ref("DRIVER", winnerOf.get(r.id))} /> : <Val v={null} />) : <span className="text-ink-3 text-xs whitespace-nowrap">{raceIsPast(r.date, u) ? "No results" : "Not run"}</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            )}
          </section>

          <aside className="space-y-6">
            <section>
              <SectionHeading>Champions</SectionHeading>
              <table className="agate" data-testid="gn-champions">
                <thead><tr><th>Year</th><th>Driver</th><th>Owner</th></tr></thead>
                <tbody>
                  {seasons.map((s) => {
                    const f = finals.find((x) => x.year === s.year);
                    return (
                      <tr key={s.id}>
                        <td className="display font-bold"><Link className="link" href={seasonPath(series, s.year)}>{s.year}</Link></td>
                        <td>{f?.driver?.driverId ? <Ref r={ref("DRIVER", f.driver.driverId)} /> : <span className="text-ink-3 text-xs">Not decided</span>}</td>
                        <td>{f?.owner ? <Ref r={ref(standingsSubject(f.owner).type, standingsSubject(f.owner).id)} /> : <span className="text-ink-3 text-xs">Not decided</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="mt-1 text-xs text-ink-3">A champion is shown only once a season is complete in the archive.</p>
            </section>
            <section>
              <SectionHeading>Records &amp; Comparisons</SectionHeading>
              <ul className="space-y-1 text-sm">
                <li><Link className="link" href="/records?series=gn">Grand National Record Book</Link></li>
                <li><Link className="link" href="/compare/drivers?series=gn">Compare drivers in the Grand National Series</Link></li>
              </ul>
            </section>
          </aside>
        </div>
      )}
    </>
  );
}
