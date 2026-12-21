import Link from "next/link";
import { PhotoFigure } from "@/components/public/EditorialDoc";
import { ChampionHero, RaceWinners, StandingsCard } from "@/components/public/SeasonShowcase";
import { TimelineList } from "@/components/public/TimelineList";
import { EmptyState } from "@/components/ui/EmptyState";
import { FactBox } from "@/components/ui/FactBox";
import { Markdown } from "@/components/ui/Markdown";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Val } from "@/components/ui/Val";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { fmtInt, humanize } from "@/lib/format";
import { loadFrontPage, linkedDocs, type LinkedDoc } from "@/lib/queries/front-page";
import { loadShowcase } from "@/lib/queries/showcase";
import { getPremierSeries, publishedContent, seriesNameIn } from "@/lib/queries/public";
import { raceIsPast, visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";

/** First paragraph of a markdown body, for teasers. */
function lede(body: string): string {
  return body.split(/\n\s*\n/).find((p) => p.trim() && !p.trim().startsWith("#") && !p.trim().startsWith("!["))?.trim() ?? "";
}

function plain(md: string, n = 220) {
  const t = md.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[#*_>`]/g, "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n).replace(/\s+\S*$/, "")}…` : t;
}

function Kicker({ children }: { children: React.ReactNode }) {
  return <div className="display text-xs text-red tracking-[0.15em] font-semibold uppercase">{children}</div>;
}

function docKicker(d: LinkedDoc) {
  return d.category ? humanize(d.category) : humanize(d.kind);
}

function StoryTeaser({ d, size = "sm" }: { d: LinkedDoc; size?: "lg" | "sm" }) {
  return (
    <article>
      <Kicker>
        {docKicker(d)}
        {d.date && <> · {formatPartialDate(d.date, "DAY", "short")}</>}
      </Kicker>
      <Link href={d.href ?? "#"} className={`font-sans font-bold leading-tight link block ${size === "lg" ? "text-3xl md:text-4xl mt-1" : "text-lg"}`}>
        {d.title}
      </Link>
      {d.subtitle && <p className={`font-sans text-ink-2 ${size === "lg" ? "text-lg mt-1" : "text-sm"}`}>{d.subtitle}</p>}
      <p className={`font-sans text-ink-2 ${size === "lg" ? "mt-2" : "text-sm line-clamp-3"}`}>{plain(d.body, size === "lg" ? 420 : 180)}</p>
    </article>
  );
}

export default async function HomePage() {
  const u = await getUniverse();
  const series = await getPremierSeries();

  const [lastSeason, currentSeason, counts, seasons, latestContent, front, showcase] = await Promise.all([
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
    linkedDocs(u, { kind: { in: ["RACE_RECAP", "SEASON_SUMMARY", "BIOGRAPHY"] } }, { take: 4 }),
    loadFrontPage(u),
    loadShowcase(),
  ]);

  const lastSummary = lastSeason ? await publishedContent(u, { kind: "SEASON_SUMMARY", seasonId: lastSeason.id }) : null;
  const decades = new Map<number, number[]>();
  for (const s of seasons) {
    const d = Math.floor(s.year / 10) * 10;
    decades.set(d, [...(decades.get(d) ?? []), s.year]);
  }
  const [seasonCount, raceCount, driverCount, trackCount] = counts;
  const { stories, spotlight, raceOfWeek, thisWeek, photo, retrospectives, championships, rivalries } = front;
  const [leadStory, ...moreStories] = stories;
  // One photograph is not printed twice on the same page.
  const photoFeature = photo && photo.photo.id !== leadStory?.lead?.id ? photo : null;

  return (
    <div className="space-y-10">
      {/* The latest season on file: champion, standings, winners */}
      {showcase && (
        <>
          <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
            <ChampionHero s={showcase} />
            {showcase.standings.length > 0 && <StandingsCard s={showcase} />}
          </div>
          <RaceWinners s={showcase} />
        </>
      )}

      {/* Featured stories */}
      {leadStory && (
        <section className="card p-5 md:p-6">
          <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
            <div className={leadStory.lead ? "grid gap-5 md:grid-cols-[1fr_1fr]" : ""}>
              {leadStory.lead && <PhotoFigure p={leadStory.lead} />}
              <StoryTeaser d={leadStory} size="lg" />
            </div>
            {moreStories.length > 0 && (
              <div className="space-y-4 lg:border-l lg:border-rule lg:pl-6">
                <div className="display font-bold uppercase tracking-wider text-sm border-b-2 border-ink">Also in the Archive</div>
                {moreStories.map((d) => <StoryTeaser key={d.id} d={d} />)}
              </div>
            )}
          </div>
        </section>
      )}

      <div className="grid gap-10 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-10 min-w-0">
          {/* The most recently completed season (when it is on file and not already featured above) */}
          {lastSeason && lastSeason.year !== showcase?.year && (
          <section>
            <SectionHeading as={leadStory || showcase ? "h2" : "h1"} kicker={seriesNameIn(series, u.lastCompletedYear) ?? undefined}>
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
            ) : null}
          </section>
          )}

          {/* Race of the week */}
          {raceOfWeek && (
            <section>
              <SectionHeading kicker={`${raceOfWeek.year} · ${raceOfWeek.track}`}>Race of the Week</SectionHeading>
              <div className="card p-4">
                <Link href={raceOfWeek.href} className="font-sans font-bold text-2xl link">
                  {raceOfWeek.headline ?? raceOfWeek.recap?.title ?? `${raceOfWeek.year} ${raceOfWeek.name}`}
                </Link>
                <p className="display text-xs tracking-wider text-ink-3 uppercase mt-1">
                  {raceOfWeek.name} · <Val v={formatPartialDate(raceOfWeek.date, raceOfWeek.datePrecision as never)} />
                  {raceOfWeek.winner && (
                    <>
                      {" "}· Won by <Link className="link" href={raceOfWeek.winner.href}>{raceOfWeek.winner.name}</Link>
                    </>
                  )}
                </p>
                {(raceOfWeek.blurb || raceOfWeek.recap) && (
                  <p className="font-sans text-ink-2 mt-2">{raceOfWeek.blurb ?? plain(raceOfWeek.recap!.body, 360)}</p>
                )}
                <Link href={raceOfWeek.href} className="display text-red font-semibold tracking-wider text-sm mt-2 inline-block">
                  {raceOfWeek.recap ? "Read the race report →" : "Results and box score →"}
                </Link>
              </div>
            </section>
          )}

          {/* This week in history */}
          {thisWeek.length > 0 && (
          <section>
            <SectionHeading kicker={formatPartialDate(u.currentDate, "DAY") ?? undefined}>This Week in History</SectionHeading>
            {thisWeek.length > 0 ? (
              <ul className="card divide-y divide-rule px-4">
                {thisWeek.map((r) => (
                  <li key={r.id} className="py-2 flex gap-4">
                    <span className="display font-bold text-red text-lg w-14 shrink-0 num">{r.year}</span>
                    <span>
                      <Link className="link font-semibold" href={`/seasons/${r.year}/races/${r.slug}`}>
                        {r.name}
                      </Link>{" "}
                      <span className="text-ink-3">
                        — {r.track}, {formatPartialDate(r.date, "DAY", "short")}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
          )}

          {/* Season retrospectives */}
          {retrospectives.length > 0 && (
            <section>
              <SectionHeading kicker="Looking back">Season Retrospectives</SectionHeading>
              <div className="grid gap-6 md:grid-cols-3">
                {retrospectives.map(({ label, doc }) => (
                  <article key={doc.id} className="border-t-2 border-ink pt-2">
                    <Kicker>{label}</Kicker>
                    <Link href={doc.href ?? "#"} className="font-sans font-bold text-lg leading-tight link block">{doc.title}</Link>
                    <p className="text-sm text-ink-2 font-sans line-clamp-4">{plain(doc.body, 200)}</p>
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* Championship features */}
          {(championships.docs.length > 0 || championships.champions.length > 0) && (
            <section>
              <SectionHeading kicker="The title chase">Championship Features</SectionHeading>
              <div className="grid gap-6 md:grid-cols-[1fr_16rem]">
                <div className="space-y-5">
                  {championships.docs.length ? (
                    championships.docs.map((d) => <StoryTeaser key={d.id} d={d} />)
                  ) : (
                    <p className="font-sans text-ink-2">The champions of recent seasons, as decided in the final standings.</p>
                  )}
                </div>
                {championships.champions.length > 0 && (
                  <div>
                    <div className="display font-bold uppercase tracking-wider text-sm border-b-2 border-ink mb-2">Recent Champions</div>
                    <TimelineList items={championships.champions} groupByYear={false} />
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Rivalries */}
          {(rivalries.docs.length > 0 || rivalries.events.length > 0) && (
            <section>
              <SectionHeading kicker="Head to head">Great Rivalries</SectionHeading>
              <div className="grid gap-6 md:grid-cols-2">
                {rivalries.docs.map((d) => <StoryTeaser key={d.id} d={d} />)}
                {rivalries.events.length > 0 && <TimelineList items={rivalries.events} groupByYear={false} />}
              </div>
            </section>
          )}

          {/* The coming season */}
          {currentSeason && currentSeason.races.length > 0 && (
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
            ) : null}
          </section>
          )}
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

          {spotlight && (
            <section>
              <SectionHeading as="h3">Driver Spotlight</SectionHeading>
              {spotlight.photo && <PhotoFigure p={spotlight.photo} />}
              <Link href={spotlight.href} className="font-sans font-bold text-2xl link block mt-2">{spotlight.headline ?? spotlight.name}</Link>
              {spotlight.headline && <div className="display text-xs tracking-wider uppercase text-ink-3">{spotlight.name}</div>}
              {spotlight.career && (
                <dl className="grid grid-cols-5 text-center border-y-2 border-ink my-2 py-1 num">
                  {([["Starts", spotlight.career.starts], ["Wins", spotlight.career.wins], ["Poles", spotlight.career.poles], ["Top 5", spotlight.career.top5], ["Titles", spotlight.career.titles]] as const).map(([k, v]) => (
                    <div key={k}>
                      <dt className="display text-[0.65rem] tracking-wider uppercase text-ink-3">{k}</dt>
                      <dd className="display font-bold text-lg">{fmtInt(v)}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <p className="text-sm font-sans text-ink-2">{spotlight.blurb ?? (spotlight.bio ? plain(spotlight.bio.body, 200) : "")}</p>
              <Link href={spotlight.href} className="display text-red font-semibold tracking-wider text-sm">Career record →</Link>
            </section>
          )}

          {photoFeature && (
            <section>
              <SectionHeading as="h3">From the Photo Files</SectionHeading>
              <PhotoFigure p={photoFeature.photo} />
              {photoFeature.headline && <div className="font-sans font-bold mt-1">{photoFeature.href ? <Link className="link" href={photoFeature.href}>{photoFeature.headline}</Link> : photoFeature.headline}</div>}
              {photoFeature.blurb && <p className="text-sm font-sans text-ink-2">{photoFeature.blurb}</p>}
            </section>
          )}

          <section className="card p-4">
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
            <p className="mt-3 text-sm">
              <Link className="link" href="/timeline">The historical timeline →</Link>
              <br />
              <Link className="link" href="/news">The news archive →</Link>
            </p>
          </section>

          {latestContent.length > 0 && (
          <section className="card p-4">
            <SectionHeading as="h3">From the Archive</SectionHeading>
            {latestContent.length > 0 ? (
              <ul className="space-y-4">
                {latestContent.map((c) => (
                  <li key={c.id}>
                    <Kicker>{humanize(c.kind)}</Kicker>
                    {c.href ? (
                      <Link href={c.href} className="display text-lg font-bold leading-tight link">{c.title}</Link>
                    ) : (
                      <div className="display text-lg font-bold leading-tight">{c.title}</div>
                    )}
                    <p className="text-sm text-ink-2 line-clamp-3 font-sans">{plain(c.body, 180)}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
          )}
        </div>
      </div>
    </div>
  );
}
