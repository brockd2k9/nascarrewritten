import Link from "next/link";
import { notFound } from "next/navigation";
import { SimulatedBanner } from "@/components/admin/simulation";
import { EmptyRow, Notice, PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { attributesFor } from "@/simulation/attributes";
import { SEGMENTS, SUBJECT_TITLE, isSegment, listSubjects } from "../../subjects";

export default async function RatingSubjects({ params, searchParams }: { params: Promise<{ subject: string }>; searchParams: Promise<{ q?: string }> }) {
  const { subject } = await params;
  if (!isSegment(subject)) notFound();
  const type = SEGMENTS[subject];
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 100);
  const counts = await db.simRating.groupBy({ by: ["subjectId"], where: { subjectType: type }, _count: true, _min: { seasonFrom: true }, _max: { seasonFrom: true } });
  const byId = new Map(counts.map((c) => [c.subjectId, c]));
  const rows = await listSubjects(subject, q, counts.map((c) => c.subjectId));
  const attrs = attributesFor(type);
  const t = SUBJECT_TITLE[subject];

  return (
    <>
      <PageHeader title={t.plural} kicker="Simulation Center · ratings · admin only" back={{ href: "/admin/simulation", label: "Simulation Center" }} />
      <SimulatedBanner>Ratings are simulation inputs: season-specific, 1–100, never shown publicly and never counted in statistics.</SimulatedBanner>
      <div className="mb-4 max-w-3xl">
        <Notice>
          {attrs.length} attributes ({attrs.filter((a) => a.used).length} read by the current model). A rating holds from its first season until its last season or the next
          rating for the same attribute. Documented values cite research; estimates and alternate-history values carry an explanation. Unknown is blank, never
          zero. Ratings change only when an administrator changes them or an approved consequence does.
        </Notice>
      </div>
      <form method="get" className="flex items-end gap-3 mb-3 text-sm">
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Find {t.singular.toLowerCase()}</span>
          <input name="q" defaultValue={q} className="field-input w-64" placeholder="Name or slug" />
        </label>
        <button className="btn btn-sm" type="submit">Search</button>
        {q && <Link className="link text-xs" href={`/admin/simulation/ratings/${subject}`}>Show rated only</Link>}
      </form>
      {rows.length === 100 && <p className="text-xs text-ink-3 mb-2">Showing the first 100. Search to find others.</p>}
      <table className="agate" aria-label={t.plural}>
        <thead><tr><th>{t.singular}</th><th></th><th>Ratings</th><th>Seasons rated from</th></tr></thead>
        <tbody>
          {rows.length === 0 && <EmptyRow cols={4}>{q ? "Nothing matches." : `No ${t.singular.toLowerCase()} has ratings yet. Search to add some.`}</EmptyRow>}
          {rows.map((r) => {
            const c = byId.get(r.id);
            return (
              <tr key={r.id}>
                <td><Link className="link font-semibold" href={`/admin/simulation/ratings/${subject}/${r.id}`}>{r.name}</Link></td>
                <td className="text-xs text-ink-3">{r.detail}</td>
                <td className="num">{c?._count ?? "—"}</td>
                <td className="num">{c ? (c._min.seasonFrom === c._max.seasonFrom ? c._min.seasonFrom : `${c._min.seasonFrom}–${c._max.seasonFrom}`) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
