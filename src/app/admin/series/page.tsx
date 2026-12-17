import Link from "next/link";
import { EmptyRow, PageHeader, Pill } from "@/components/admin/ui";
import { db } from "@/lib/db";

export const metadata = { title: "Series" };

export default async function SeriesList() {
  const series = await db.series.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { _count: { select: { seasons: true } } } });
  return (
    <>
      <PageHeader title="Series" kicker="Competition" actions={<Link href="/admin/series/new" className="btn">New series</Link>} />
      <table className="agate">
        <thead><tr><th>Name</th><th>Slug</th><th className="r">Seasons</th><th></th></tr></thead>
        <tbody>
          {series.length === 0 && <EmptyRow cols={4}>No series yet.</EmptyRow>}
          {series.map((s) => (
            <tr key={s.id}>
              <td><Link className="link font-semibold" href={`/admin/series/${s.id}`}>{s.name}</Link></td>
              <td className="font-mono text-xs">{s.slug}</td>
              <td className="r">{s._count.seasons}</td>
              <td>{s.isPremier && <Pill tone="ink">Premier</Pill>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
