import Link from "next/link";
import { CanonPill, EmptyRow, PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { yearRange } from "@/lib/format";

export const metadata = { title: "Tracks" };

export default async function TracksAdmin() {
  const tracks = await db.track.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { layouts: true, races: true } } } });
  return (
    <>
      <PageHeader title="Tracks" kicker="Register" actions={<Link href="/admin/tracks/new" className="btn">New track</Link>} />
      <table className="agate">
        <thead><tr><th>Track</th><th>Location</th><th>Years</th><th className="r">Layouts</th><th className="r">Races</th><th>Canon</th></tr></thead>
        <tbody>
          {tracks.length === 0 && <EmptyRow cols={6}>No tracks yet.</EmptyRow>}
          {tracks.map((t) => (
            <tr key={t.id}>
              <td><Link className="link font-semibold" href={`/admin/tracks/${t.id}`}>{t.name}</Link></td>
              <td>{[t.city, t.state].filter(Boolean).join(", ") || "—"}</td>
              <td className="num">{yearRange(t.openedYear, t.closedYear) ?? "—"}</td>
              <td className="r">{t._count.layouts}</td>
              <td className="r">{t._count.races}</td>
              <td><CanonPill status={t.canonStatus} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
