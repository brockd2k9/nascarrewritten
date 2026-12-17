import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { FactBox } from "@/components/ui/FactBox";
import { Markdown } from "@/components/ui/Markdown";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Val } from "@/components/ui/Val";
import { db } from "@/lib/db";
import { formatPartialDate, parts } from "@/lib/dates";
import { fmtInt, humanize } from "@/lib/format";
import { getPremierSeries, publishedContent, seriesNameIn } from "@/lib/queries/public";
import { raceIsPast, visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";

/** First paragraph of a markdown body, for teasers. */
function lede(body: string): string {
  return body.split(/\n\s*\n/).find((p) => p.trim() && !p.trim().startsWith("#"))?.trim() ?? "";
}

export default async function HomePage() {
  const u = await getUniverse();
  const series = await getPremierSeries();

  const [lastSeason, currentSeason, counts, seasons, latestContent, datedRaces] = await Promise.all([
    db.season.findFirst({
      where: { year: u.lastCompletedYear, series: { isPremier: true } },
      include: { _count: { select: { races: { where: { countsForPoints: true } } } } },
    }),
    db.season.findFirst({
      where: { year: u.currentYear, series: { isPremier: true } },
      include: {
        races: {
          orderBy: { sequence: "asc" },
          include: { track: { select: { name: true, slug: true, city: true, state: true } } },
        },
      },
    }),
    Promise.all([
      db.season.count({ where: visible.season(u) }),
      db.race.count({ where: visible.race(u) }),
      db.person.count({ where: { ...visible.person(u), roles: { has: "DRIVER" } } }),
      db.track.count({ where: visible.track(u) }),
    ]),
    db.season.findMany({ where: visible.season(u), select: { year: true }, orderBy: { year: "asc" } }),
    db.contentDocument.findMany({
      where: { ...visible.content(u), kind: { in: ["RACE_RECAP", "SEASON_SUMMARY"] } /* articles get public pages in Phase 4 */ },
      orderBy: [{ inUniverseDate: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
      take: 4,
      include: {
        publishedRevision: { select: { body: true } },
        race: { select: { slug: true, season: { select: { year: true } } } },
        season: { select: { year: true } },
      },
    }),
    db.race.findMany({
      where: { ...visible.race(u), date: { not: null, lt: u.currentDate }, datePrecision: "DAY" },
      select: { id: true, name: true, slug: true, date: true, season: { select: { year: true } }, track: { select: { name: true } } },
    }),
  ]);

  const lastSummary = lastSeason ? await publishedContent(u, { kind: "SEASON_SUMMARY", seasonId: lastSeason.id }) : null;

  // "This week in history": completed-era races within three days of today's month/day.
  const today = parts(u.currentDate);
  const dayOfYear = (m: number, d: number) => Date.UTC(2000, m, d) / 86_400_000;
  const todayDoy = dayOfYear(today.m, today.day);
  const thisWeek = datedRaces
    .filter((r) => {
      const p = parts(r.date!);
      const diff = Math.abs(dayOfYear(p.m, p.day) - todayDoy);
      return Math.min(diff, 366 - diff) <= 3 && p.y < today.y;
    })
    .sort((a, b) => a.date!.getTime() - b.date!.getTime());

  const decades = new Map<number, number[]>();
  for (const s of seasons) {
    const d = Math.floor(s.year / 10) * 10;
    decades.set(d, [...(decades.get(d) ?? []), s.year]);
  }

  const [seasonCount, raceCount, driverCount, trackCount] = counts;

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-10 min-w-0">
        {/* Lead story: the most recently completed season */}
        <section>
          <SectionHeading as="h1" kicker={seriesNameIn(series, u.lastCompletedYear) ?? undefined}>
            The {u.lastCompletedYear} Season
          </SectionHeading>
          {lastSeason ? (
            <div className="grid gap-6 md:grid-cols-[1fr_15rem]">
              <div>
                {lastSummary ? (
                  <>
                    <Markdown>{lede(lastSummary.body)}</Markdown>
                    <Link href={`/seasons/${lastSeason.year}`} className="display text-red font-semibold tracking-wider">
                      Read the {lastSeason.year} season review →
                    </Link>
                  </>
                ) : (
                  <EmptyState title={`The ${lastSeason.year} season review has not been published yet.`}>
                    <Link href={`/seasons/${lastSeason.year}`} className="link">
                      View the {lastSeason.year} season page
                    </Link>
                  </EmptyState>
                )}
              </div>
              <FactBox
                title={`${lastSeason.year} at a glance`}
                facts={[
                  { label: "Status", value: humanize(lastSeason.status) },
                  { label: "Points races", value: fmtInt(lastSeason.scheduledRaceCount) },
                  { label: "Races on file", value: fmtInt(lastSeason._count.races) },
                ]}
              />
            </div>
          ) : (
            <EmptyState title={`The ${u.lastCompletedYear} season has not been added to the archive yet.`} />
          )}
        </section>

        {/* The coming season */}
        <section>
          <SectionHeading kicker="Schedule">{u.currentYear} Season</SectionHeading>
          {currentSeason && currentSeason.races.length > 0 ? (
            <table className="agate">
              <thead>
                <tr>
                  <th className="r">Rd.</th>
                  <th>Date</th>
                  <th>Race</th>
                  <th>Track</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {currentSeason.races.map((r) => (
                  <tr key={r.id}>
                    <td className="r">
                      <Val v={r.round} unknownLabel="Non-points event" />
                    </td>
                    <td className="whitespace-nowrap">
                      <Val v={formatPartialDate(r.date, r.datePrecision, "short")} />
                    </td>
                    <td>
                      <Link className="link" href={`/seasons/${currentSeason.year}/races/${r.slug}`}>
                        {r.name}
                      </Link>
                    </td>
                    <td>
                      <Link className="link" href={`/tracks/${r.track.slug}`}>
                        {r.track.name}
                      </Link>
                    </td>
                    <td className="text-ink-3">{raceIsPast(r.date, u) ? humanize(r.status) : "Upcoming"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState title={`The ${u.currentYear} schedule has not been announced in the archive yet.`} />
          )}
        </section>

        {/* This week in history */}
        <section>
          <SectionHeading kicker={formatPartialDate(u.currentDate, "DAY") ?? undefined}>This Week in History</SectionHeading>
          {thisWeek.length > 0 ? (
            <ul className="divide-y divide-rule border-y border-rule">
              {thisWeek.map((r) => (
                <li key={r.id} className="py-2 flex gap-4">
                  <span className="display font-bold text-red text-lg w-14 shrink-0 num">{parts(r.date!).y}</span>
                  <span>
                    <Link className="link font-semibold" href={`/seasons/${r.season.year}/races/${r.slug}`}>
                      {r.name}
                    </Link>{" "}
                    <span className="text-ink-3">
                      — {r.track.name}, {formatPartialDate(r.date, "DAY", "short")}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No races on file were run this week in past seasons." />
          )}
        </section>
      </div>

      <div className="space-y-8">
        <FactBox
          title="The Archive"
          facts={[
            { label: "Seasons", value: fmtInt(seasonCount) },
            { label: "Races", value: fmtInt(raceCount) },
            { label: "Drivers", value: fmtInt(driverCount) },
            { label: "Tracks", value: fmtInt(trackCount) },
          ]}
          footer="Counts reflect records entered to date. The archive grows season by season."
        />

        <section>
          <SectionHeading as="h3">Seasons</SectionHeading>
          {decades.size > 0 ? (
            <div className="space-y-2 text-sm">
              {[...decades.entries()].map(([decade, years]) => (
                <div key={decade}>
                  <div className="display font-semibold text-ink-3 tracking-wider">{decade}s</div>
                  <div className="flex flex-wrap gap-x-2 num">
                    {years.map((y) => (
                      <Link key={y} href={`/seasons/${y}`} className="link">
                        {y}
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="No seasons on file yet." />
          )}
        </section>

        <section>
          <SectionHeading as="h3">From the Archive</SectionHeading>
          {latestContent.length > 0 ? (
            <ul className="space-y-4">
              {latestContent.map((c) => {
                const href =
                  c.kind === "RACE_RECAP" && c.race
                    ? `/seasons/${c.race.season.year}/races/${c.race.slug}`
                    : c.kind === "SEASON_SUMMARY" && c.season
                      ? `/seasons/${c.season.year}`
                      : null;
                return (
                  <li key={c.id}>
                    <div className="display text-xs text-red tracking-wider font-semibold">{humanize(c.kind)}</div>
                    {href ? (
                      <Link href={href} className="display text-lg font-bold leading-tight link">
                        {c.title}
                      </Link>
                    ) : (
                      <div className="display text-lg font-bold leading-tight">{c.title}</div>
                    )}
                    <p className="text-sm text-ink-2 line-clamp-3 font-serif">{lede(c.publishedRevision?.body ?? "")}</p>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState title="No articles have been published yet." />
          )}
        </section>
      </div>
    </div>
  );
}
