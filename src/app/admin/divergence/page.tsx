import Link from "next/link";
import { DecisionPill } from "@/components/admin/canon";
import { CanonPill, EmptyRow, Notice, PageHeader } from "@/components/admin/ui";
import { formatYearList } from "@/lib/validation/entities";
import { db } from "@/lib/db";

export const metadata = { title: "Divergence Ledger" };

export default async function DivergenceList({ searchParams }: { searchParams: Promise<{ decision?: string }> }) {
  const { decision } = await searchParams;
  const filter = decision === "PROPOSED" || decision === "APPROVED" || decision === "REJECTED" ? decision : null;
  const notes = await db.divergenceNote.findMany({ where: filter ? { decision: filter } : {}, orderBy: [{ year: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] });
  return (
    <>
      <PageHeader title="Divergence Ledger" kicker="Continuity · admin only" actions={<Link href="/admin/divergence/new" className="btn">New entry</Link>} />
      <div className="mb-4 max-w-3xl">
        <Notice>
          The ledger records every point where this universe departs from real history, and what must stay consistent
          afterwards. Each entry is a proposal until it is approved as canon. It is never shown on the public site.
        </Notice>
      </div>
      <p className="text-sm mb-2">
        Show:{" "}
        {[["", "All"], ["PROPOSED", "Proposed"], ["APPROVED", "Approved"], ["REJECTED", "Rejected"]].map(([v, l], i) => (
          <span key={v}>{i > 0 && " · "}{(filter ?? "") === v ? <strong>{l}</strong> : <Link className="link" href={v ? `/admin/divergence?decision=${v}` : "/admin/divergence"}>{l}</Link>}</span>
        ))}
      </p>
      <table className="agate">
        <thead><tr><th>Year</th><th>Divergence</th><th>Also affects</th><th>Class</th><th>Decision</th></tr></thead>
        <tbody>
          {notes.length === 0 && <EmptyRow cols={5}>No divergences recorded{filter ? " with this decision" : " yet"}.</EmptyRow>}
          {notes.map((n) => (
            <tr key={n.id}>
              <td className="num">{n.year ?? "—"}</td>
              <td>
                <Link className="link font-semibold" href={`/admin/divergence/${n.id}`}>{n.title}</Link>
                <div className="text-xs text-ink-3 line-clamp-2">{n.alternateOutcome}</div>
              </td>
              <td className="text-xs">{n.affectedYears.length ? formatYearList(n.affectedYears) : "—"}</td>
              <td><CanonPill status={n.status} /></td>
              <td><DecisionPill decision={n.decision} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
