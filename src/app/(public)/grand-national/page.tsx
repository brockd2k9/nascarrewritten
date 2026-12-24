import Link from "next/link";
import { ArticleHeadlines } from "@/components/public/ArticleHeadlines";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Ref } from "@/components/ui/StatBits";
import { Val } from "@/components/ui/Val";
import { db } from "@/lib/db";
import { fmtInt } from "@/lib/format";
import { articlesOfSeries } from "@/lib/queries/editorial";
import { careersAcrossSeries } from "@/lib/queries/feeder";
import { getSeries, seriesNameIn } from "@/lib/queries/public";
import { RefCollector } from "@/lib/queries/stats";
import { visible } from "@/lib/queries/visibility";
import { seasonPath, seriesWhere } from "@/lib/series";
import { getUniverse } from "@/lib/universe";

export const metadata = { title: "Grand National Series" };

/** The front door of the Grand National series: its seasons, champions and leaders, and who moved up to the Cup series. */
export default async function GrandNationalPage() {
  const u = await getUniverse();
  const series = await getSeries("grand-national");
  const seasons = await db.season.findMany({
    where: visible.season(u, "grand-national"),
    orderBy: { year: "asc" },
    include: { series: true, _count: { select: { races: { where: { countsForPoints: true } } } } },
  });
  if (!series || seasons.length === 0) {
    return (
      <>
        <SectionHeading as="h1" kicker="The road to the Cup series">Grand National Series</SectionHeading>
        <EmptyState title="No Grand National seasons have been added to the archive yet." />
      </>
    );
  }
  const own = seriesWhere("grand-national");
  const [titles, leaders, careers, articles] = await Promise.all([
    db.standingsRow.findMany({ where: { seasonId: { in: seasons.filter((s) => s.status === "COMPLETE").map((s) => s.id) }, championship: "DRIVER", isFinal: true, position: 1 }, select: { seasonId: true, driverId: true, points: true, wins: true } }),
    db.statLine.findMany({ where: { series: own, scope: "CAREER", subjectType: "DRIVER", starts: { gt: 0 } }, orderBy: [{ wins: "desc" }, { top5: "desc" }, { starts: "desc" }, { subjectId: "asc" }], take: 10 }),
    careersAcrossSeries(),
    articlesOfSeries(u, "grand-national", 8),
  ]);
  const refs = new RefCollector();
  for (const t of titles) refs.add("DRIVER", t.driverId);
  for (const l of leaders) refs.add("DRIVER", l.subjectId);
  for (const c of [...careers.movedUp, ...careers.cupRegulars]) refs.add("DRIVER", c.driverId);
  const ref = await refs.resolve();
  const titleOf = (seasonId: string) => titles.filter((t) => t.seasonId === seasonId);

  return (
    <>
      <SectionHeading as="h1" kicker="The road to the Cup series">Grand National Series</SectionHeading>
      <p className="-mt-1 mb-2 font-sans text-lg max-w-prose">{series.description ?? "The series where drivers work their way up to the Cup series, and where established Cup drivers sometimes race."}</p>
      <p className="mb-6 text-sm text-ink-2 max-w-prose">
        It is a championship of its own. Its results count only in <Link className="link" href="/grand-national/records">its own record book</Link>, never in the Cup series&apos;.
      </p>
      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-8 min-w-0">
          <section>
            <SectionHeading action={<Link className="link display text-sm tracking-wider" href="/grand-national/seasons">All seasons →</Link>}>Seasons</SectionHeading>
            <div className="overflow-x-auto">
              <table className="agate">
                <thead><tr><th>Year</th><th>Series</th><th className="r">Races</th><th>Champion</th><th className="r">Wins</th></tr></thead>
                <tbody>
                  {seasons.map((s) => {
                    const t = titleOf(s.id);
                    return (
                      <tr key={s.id}>
                        <td className="display font-bold text-base"><Link className="link" href={seasonPath(s)}>{s.year}</Link></td>
                        <td>{seriesNameIn(series, s.year)}</td>
                        <td className="r">{fmtInt(s._count.races)}</td>
                        <td>{t.length === 1 ? <Ref r={ref("DRIVER", t[0]!.driverId)} /> : <span className="text-ink-3">{s.year === u.currentYear ? "Upcoming" : "Not yet decided"}</span>}</td>
                        <td className="r">{t.length === 1 ? t[0]!.wins : ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <SectionHeading action={<Link className="link display text-sm tracking-wider" href="/grand-national/records">Record book →</Link>}>Most Grand National Wins</SectionHeading>
            {leaders.length === 0 ? (
              <EmptyState title="No Grand National results have been published yet." />
            ) : (
              <table className="agate">
                <thead><tr><th>Driver</th><th className="r">Starts</th><th className="r">Wins</th><th className="r">Poles</th><th className="r">Top 5</th><th className="r">Top 10</th><th className="r">Titles</th></tr></thead>
                <tbody>
                  {leaders.map((l) => (
                    <tr key={l.key}>
                      <td><Ref r={ref("DRIVER", l.subjectId)} /></td>
                      <td className="r">{l.starts}</td><td className="r">{l.wins}</td><td className="r">{l.poles}</td><td className="r">{l.top5}</td><td className="r">{l.top10}</td>
                      <td className="r"><Val v={l.championships} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {articles.length > 0 && (
            <section>
              <SectionHeading>From the News Archive</SectionHeading>
              <ArticleHeadlines articles={articles} />
            </section>
          )}
        </div>
        <div className="space-y-8">
          {careers.movedUp.length > 0 && (
            <section data-testid="moved-up">
              <SectionHeading>Moved Up to the Cup Series</SectionHeading>
              <ul className="text-sm space-y-1">
                {careers.movedUp.map((c) => (
                  <li key={c.driverId}><Ref r={ref("DRIVER", c.driverId)} /> <span className="text-ink-3">Grand National {c.firstGn}, Cup {c.firstCup}</span></li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-ink-3">Drivers who raced in the Grand National series in a season before their first in Cup, with the first year in each.</p>
            </section>
          )}
          {careers.cupRegulars.length > 0 && (
            <section>
              <SectionHeading>Cup Drivers in the Series</SectionHeading>
              <ul className="text-sm space-y-1">
                {careers.cupRegulars.map((c) => (
                  <li key={c.driverId}><Ref r={ref("DRIVER", c.driverId)} /> <span className="text-ink-3">{c.gnStarts} start{c.gnStarts === 1 ? "" : "s"}, {c.gnWins} win{c.gnWins === 1 ? "" : "s"}</span></li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-ink-3">Drivers who had already started a Cup race when they first raced here.</p>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
