import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Val } from "@/components/ui/Val";
import { db } from "@/lib/db";
import { fmtInt, humanize } from "@/lib/format";
import { getPremierSeries, seriesNameIn } from "@/lib/queries/public";
import { visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";

export const metadata = { title: "Seasons" };

export default async function SeasonsPage() {
  const u = await getUniverse();
  const series = await getPremierSeries();
  const seasons = await db.season.findMany({
    where: visible.season(u),
    orderBy: { year: "desc" },
    include: { _count: { select: { races: { where: { countsForPoints: true } } } } },
  });

  return (
    <>
      <SectionHeading as="h1" kicker="Season by season">
        Seasons
      </SectionHeading>
      {seasons.length === 0 ? (
        <EmptyState title="No seasons have been added to the archive yet." />
      ) : (
        <table className="agate max-w-3xl">
          <thead>
            <tr>
              <th>Year</th>
              <th>Series</th>
              <th className="r">Points races</th>
              <th className="r">On file</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {seasons.map((s) => (
              <tr key={s.id}>
                <td className="display font-bold text-base">
                  <Link href={`/seasons/${s.year}`} className="link">
                    {s.year}
                  </Link>
                </td>
                <td>{seriesNameIn(series, s.year)}</td>
                <td className="r">
                  <Val v={fmtInt(s.scheduledRaceCount)} />
                </td>
                <td className="r">{fmtInt(s._count.races)}</td>
                <td className="text-ink-3">{s.year === u.currentYear ? "Upcoming" : humanize(s.status)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
