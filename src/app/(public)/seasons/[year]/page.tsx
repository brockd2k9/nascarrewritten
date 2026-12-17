import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/ui/EmptyState";
import { FactBox } from "@/components/ui/FactBox";
import { Markdown } from "@/components/ui/Markdown";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Val } from "@/components/ui/Val";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { fmtInt, humanize } from "@/lib/format";
import { getPremierSeries, publishedContent, seriesNameIn } from "@/lib/queries/public";
import { raceIsPast, visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";

type Props = { params: Promise<{ year: string }> };

export async function generateMetadata({ params }: Props) {
  const { year } = await params;
  return { title: `${year} Season` };
}

export default async function SeasonPage({ params }: Props) {
  const { year: yearParam } = await params;
  const year = Number(yearParam);
  if (!Number.isInteger(year)) notFound();
  const u = await getUniverse();
  const series = await getPremierSeries();
  const season = await db.season.findFirst({
    where: { ...visible.season(u), year },
    include: {
      driverPointsSystem: { select: { name: true } },
      races: {
        orderBy: { sequence: "asc" },
        include: {
          track: { select: { name: true, slug: true, city: true, state: true } },
          layout: { select: { lengthMiles: true, surface: true } },
        },
      },
    },
  });
  if (!season) notFound();

  const summary = await publishedContent(u, { kind: "SEASON_SUMMARY", seasonId: season.id });
  const [prev, next] = await Promise.all([
    db.season.findFirst({ where: { ...visible.season(u), year: { lt: year } }, orderBy: { year: "desc" }, select: { year: true } }),
    db.season.findFirst({ where: { ...visible.season(u), year: { gt: year } }, orderBy: { year: "asc" }, select: { year: true } }),
  ]);
  const pointsRaces = season.races.filter((r) => r.countsForPoints);

  return (
    <>
      <nav className="display text-sm tracking-wider flex justify-between mb-2 text-ink-3">
        <span>{prev && <Link className="hover:text-red" href={`/seasons/${prev.year}`}>← {prev.year}</Link>}</span>
        <span>{next && <Link className="hover:text-red" href={`/seasons/${next.year}`}>{next.year} →</Link>}</span>
      </nav>
      <SectionHeading as="h1" kicker={seriesNameIn(series, year) ?? undefined}>
        {year} Season
      </SectionHeading>

      <div className="grid gap-8 lg:grid-cols-[1fr_18rem]">
        <div className="space-y-8 min-w-0">
          {summary ? (
            <section>
              <Markdown>{summary.body}</Markdown>
            </section>
          ) : null}

          <section>
            <SectionHeading>Schedule &amp; Results</SectionHeading>
            {season.races.length === 0 ? (
              <EmptyState title={`No races of the ${year} season have been entered yet.`} />
            ) : (
              <table className="agate">
                <thead>
                  <tr>
                    <th className="r">Rd.</th>
                    <th>Date</th>
                    <th>Race</th>
                    <th>Track</th>
                    <th className="r">Laps</th>
                    <th>Surface</th>
                  </tr>
                </thead>
                <tbody>
                  {season.races.map((r) => (
                    <tr key={r.id}>
                      <td className="r">{r.round ?? <span className="text-ink-3 text-xs display">NP</span>}</td>
                      <td className="whitespace-nowrap">
                        <Val v={formatPartialDate(r.date, r.datePrecision, "short")} />
                      </td>
                      <td>
                        <Link className="link" href={`/seasons/${year}/races/${r.slug}`}>
                          {r.name}
                        </Link>
                        {r.status !== "COMPLETED" && raceIsPast(r.date, u) && (
                          <span className="ml-2 text-xs display text-red">{humanize(r.status)}</span>
                        )}
                      </td>
                      <td>
                        <Link className="link" href={`/tracks/${r.track.slug}`}>
                          {r.track.name}
                        </Link>
                      </td>
                      <td className="r">
                        <Val v={fmtInt(r.actualLaps ?? r.scheduledLaps)} />
                      </td>
                      <td>
                        <Val v={r.layout && r.layout.surface !== "UNKNOWN" ? humanize(r.layout.surface) : null} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="mt-2 text-xs text-ink-3">NP = non-points event. — = not known.</p>
          </section>
        </div>

        <FactBox
          title={`${year} Facts`}
          facts={[
            { label: "Series", value: seriesNameIn(series, year) },
            { label: "Points races", value: fmtInt(season.scheduledRaceCount) },
            { label: "Races on file", value: `${fmtInt(pointsRaces.length)} points, ${fmtInt(season.races.length - pointsRaces.length)} other` },
            { label: "Points system", value: season.driverPointsSystem?.name ?? null },
          ]}
        />
      </div>
    </>
  );
}
