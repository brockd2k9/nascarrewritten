import Link from "next/link";
import { CanonPill, EmptyRow, Notice, PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";

export const metadata = { title: "Divergence Ledger" };

export default async function DivergenceList() {
  const notes = await db.divergenceNote.findMany({ orderBy: [{ year: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] });
  return (
    <>
      <PageHeader title="Divergence Ledger" kicker="Continuity · admin only" actions={<Link href="/admin/divergence/new" className="btn">New entry</Link>} />
      <div className="mb-4 max-w-3xl">
        <Notice>
          The ledger records every point where this universe departs from real history, and what must stay consistent
          afterwards. It is never shown on the public site.
        </Notice>
      </div>
      <table className="agate">
        <thead><tr><th>Year</th><th>Divergence</th><th>Concerns</th><th>Class</th></tr></thead>
        <tbody>
          {notes.length === 0 && <EmptyRow cols={4}>No divergences recorded yet.</EmptyRow>}
          {notes.map((n) => (
            <tr key={n.id}>
              <td className="num">{n.year ?? "—"}</td>
              <td>
                <Link className="link font-semibold" href={`/admin/divergence/${n.id}`}>{n.title}</Link>
                <div className="text-xs text-ink-3 line-clamp-2">{n.alternateOutcome}</div>
              </td>
              <td className="text-xs">{n.entityType ?? "General"}</td>
              <td><CanonPill status={n.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
