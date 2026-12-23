import Link from "next/link";
import { CanonPill, EmptyRow, PageHeader, Pill } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { seriesNameIn } from "@/lib/queries/public";
import { humanize } from "@/lib/format";

export const metadata = { title: "Seasons" };

export default async function SeasonsAdmin() {
  const seasons = await db.season.findMany({
    orderBy: [{ year: "desc" }],
    include: { series: { select: { name: true, names: { orderBy: { startYear: "asc" } } } }, driverPointsSystem: { select: { name: true } }, _count: { select: { races: true } } },
  });
  return (
    <>
      <PageHeader title="Seasons" kicker="Competition" actions={<Link href="/admin/seasons/new" className="btn">New season</Link>} />
      <table className="agate">
        <thead><tr><th>Year</th><th>Series</th><th>Status</th><th className="r">Races</th><th>Points system</th><th>Canon</th><th></th></tr></thead>
        <tbody>
          {seasons.length === 0 && <EmptyRow cols={7}>No seasons yet. Create the first season to start building the archive.</EmptyRow>}
          {seasons.map((s) => (
            <tr key={s.id}>
              <td><Link className="link font-semibold" href={`/admin/seasons/${s.id}`}>{s.year}</Link></td>
              <td>{seriesNameIn(s.series, s.year)}</td>
              <td>{humanize(s.status)}</td>
              <td className="r"><Link className="link" href={`/admin/races?season=${s.id}`}>{s._count.races}</Link></td>
              <td>{s.driverPointsSystem?.name ?? <Pill tone="warn">not set</Pill>}</td>
              <td><CanonPill status={s.canonStatus} /></td>
              <td>{s.isLocked && <Pill tone="ink">Locked</Pill>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
