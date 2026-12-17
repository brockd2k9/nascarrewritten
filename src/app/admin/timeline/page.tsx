import Link from "next/link";
import { AdminForm } from "@/components/admin/AdminForm";
import { Card, PageHeader, Pill } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { humanize } from "@/lib/format";
import { createTimelineEventAction } from "./actions";
import { TimelineFields } from "./TimelineFields";

export const metadata = { title: "Timeline" };

export default async function TimelineAdmin({ searchParams }: { searchParams: Promise<{ decade?: string }> }) {
  const { decade } = await searchParams;
  const d = decade && /^\d{4}$/.test(decade) ? Number(decade) : null;
  const events = await db.timelineEvent.findMany({
    where: d ? { year: { gte: d, lte: d + 9 } } : {},
    orderBy: [{ year: "asc" }, { date: "asc" }],
    take: 500,
    select: { id: true, year: true, title: true, category: true, isPublic: true, importance: true, divergenceNoteId: true },
  });
  return (
    <>
      <PageHeader title="Historical Timeline" kicker="Editorial" actions={<Link className="btn btn-secondary" href="/timeline" target="_blank">Public timeline ↗</Link>} />
      <p className="text-sm text-ink-3 mb-4 max-w-3xl">
        The public timeline combines these curated events with events derived from the record (championships, first victories, debuts, team formations, track openings and
        reconfigurations, points-system changes). Events started from a divergence note carry only the in-universe outcome and begin hidden.
      </p>
      <nav className="flex flex-wrap gap-1 mb-4 text-sm display">
        <Link href="/admin/timeline" className={`px-2 py-0.5 border ${!d ? "bg-ink text-paper border-ink" : "border-rule"}`}>All</Link>
        {[1940, 1950, 1960, 1970, 1980, 1990].map((x) => (
          <Link key={x} href={`/admin/timeline?decade=${x}`} className={`px-2 py-0.5 border ${d === x ? "bg-ink text-paper border-ink" : "border-rule"}`}>{x}s</Link>
        ))}
      </nav>
      <div className="grid gap-6 xl:grid-cols-[1fr_26rem]">
        <table className="agate">
          <thead><tr><th>Year</th><th>Event</th><th>Category</th><th></th></tr></thead>
          <tbody>
            {events.length === 0 && <tr><td colSpan={4} className="italic text-ink-3">No curated events.</td></tr>}
            {events.map((e) => (
              <tr key={e.id}>
                <td className="num">{e.year}</td>
                <td><Link className="link" href={`/admin/timeline/${e.id}`}>{e.title}</Link></td>
                <td className="text-xs">{humanize(e.category)}</td>
                <td className="space-x-1 whitespace-nowrap">
                  {!e.isPublic && <Pill tone="warn">hidden</Pill>}
                  {e.importance === 1 && <Pill tone="ok">landmark</Pill>}
                  {e.divergenceNoteId && <Pill tone="muted">from ledger</Pill>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Card title="Add an Event">
          <AdminForm action={createTimelineEventAction} submitLabel="Add event">
            <TimelineFields />
          </AdminForm>
        </Card>
      </div>
    </>
  );
}
