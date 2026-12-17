import Link from "next/link";
import { EmptyRow, PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";

export const metadata = { title: "Change History" };

const PAGE = 50;

export default async function HistoryPage({ searchParams }: { searchParams: Promise<{ page?: string; entity?: string; id?: string }> }) {
  const { page: rawPage, entity, id } = await searchParams;
  const page = Math.max(1, Number(rawPage) || 1);
  const where = entity || id ? { records: { some: { ...(entity ? { entityType: entity } : {}), ...(id ? { entityId: id } : {}) } } } : {};
  const [sets, total] = await Promise.all([
    db.changeSet.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE,
      take: PAGE,
      include: { author: { select: { name: true } }, records: { select: { entityType: true, operation: true } } },
    }),
    db.changeSet.count({ where }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const qs = (p: number) => `?page=${p}${entity ? `&entity=${entity}` : ""}${id ? `&id=${id}` : ""}`;
  return (
    <>
      <PageHeader title="Change History" kicker="Continuity" />
      <p className="text-sm text-ink-3 mb-4 max-w-3xl">
        Every change to the archive is recorded with what the data looked like before and after. Times are UTC.
        {(entity || id) && <> Filtered. <Link className="link" href="/admin/history">Show all</Link></>}
      </p>
      <table className="agate">
        <thead><tr><th>When</th><th>Change</th><th>Records</th><th>By</th><th>Reason</th></tr></thead>
        <tbody>
          {sets.length === 0 && <EmptyRow cols={5}>No changes recorded.</EmptyRow>}
          {sets.map((s) => {
            const kinds = [...new Set(s.records.map((r) => r.entityType))];
            return (
              <tr key={s.id}>
                <td className="whitespace-nowrap text-xs text-ink-3">{s.createdAt.toISOString().slice(0, 19).replace("T", " ")}</td>
                <td><Link className="link" href={`/admin/history/${s.id}`}>{s.summary}</Link></td>
                <td className="text-xs">{s.records.length} · {kinds.join(", ")}</td>
                <td className="text-xs">{s.author?.name ?? "—"}</td>
                <td className="text-xs italic">{s.reason ?? ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {pages > 1 && (
        <nav className="flex gap-3 mt-4 text-sm display">
          {page > 1 && <Link className="link" href={qs(page - 1)}>← Newer</Link>}
          <span className="text-ink-3">Page {page} of {pages}</span>
          {page < pages && <Link className="link" href={qs(page + 1)}>Older →</Link>}
        </nav>
      )}
    </>
  );
}
