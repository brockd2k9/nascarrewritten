import Link from "next/link";
import { CanonPill, EmptyRow, PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { yearRange } from "@/lib/format";

export const metadata = { title: "Teams" };

export default async function TeamsAdmin() {
  const teams = await db.team.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { entries: true, ownerships: true } } } });
  return (
    <>
      <PageHeader title="Teams" kicker="Register" actions={<Link href="/admin/teams/new" className="btn">New team</Link>} />
      <table className="agate">
        <thead><tr><th>Team</th><th>Years</th><th className="r">Owners</th><th className="r">Entries</th><th>Canon</th></tr></thead>
        <tbody>
          {teams.length === 0 && <EmptyRow cols={5}>No teams yet.</EmptyRow>}
          {teams.map((t) => (
            <tr key={t.id}>
              <td><Link className="link font-semibold" href={`/admin/teams/${t.id}`}>{t.name}</Link></td>
              <td className="num">{yearRange(t.foundedYear, t.closedYear) ?? "—"}</td>
              <td className="r">{t._count.ownerships}</td>
              <td className="r">{t._count.entries}</td>
              <td><CanonPill status={t.canonStatus} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
