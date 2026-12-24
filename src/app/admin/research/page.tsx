import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { CONFIDENCE_LABEL, ConfidencePill } from "@/components/admin/canon";
import { EmptyRow, Notice, PageHeader, Pill } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { CANON_ENUMS } from "@/lib/validation/canon";
import { raceLabel, SEASON_REF } from "@/lib/series";

export const metadata = { title: "Research" };

export default async function ResearchList({ searchParams }: { searchParams: Promise<{ confidence?: string; kind?: string; year?: string; q?: string }> }) {
  const sp = await searchParams;
  const where: Prisma.ResearchReferenceWhereInput = {};
  if ((CANON_ENUMS.confidence as string[]).includes(sp.confidence ?? "")) where.confidence = sp.confidence as never;
  if (sp.kind === "SOURCE" || sp.kind === "NOTE") where.kind = sp.kind;
  if (sp.year && /^\d{4}$/.test(sp.year)) where.seasonYear = Number(sp.year);
  if (sp.q?.trim()) where.OR = [{ title: { contains: sp.q.trim(), mode: "insensitive" } }, { publisher: { contains: sp.q.trim(), mode: "insensitive" } }, { supports: { contains: sp.q.trim(), mode: "insensitive" } }];
  const rows = await db.researchReference.findMany({
    where,
    orderBy: [{ seasonYear: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    take: 500,
    include: {
      person: { select: { firstName: true, lastName: true, suffix: true } },
      team: { select: { name: true } },
      manufacturer: { select: { name: true } },
      track: { select: { name: true } },
      race: { select: { name: true, season: SEASON_REF } },
      divergenceNote: { select: { title: true } },
    },
  });
  return (
    <>
      <PageHeader title="Research" kicker="Sources & notes · admin only" actions={<Link href="/admin/research/new" className="btn">New reference</Link>} />
      <div className="mb-4 max-w-3xl">
        <Notice>
          Sources and working notes behind the canon. They are never shown publicly and never become canon on their own: a fact is established only by an approved
          season plan or decision. Record only sources you have consulted, and only what they actually say.
        </Notice>
      </div>
      <form className="flex flex-wrap items-end gap-3 mb-3 text-sm" method="get">
        <label><span className="display text-xs font-semibold tracking-wider text-ink-2 block">Search</span><input name="q" defaultValue={sp.q ?? ""} className="field-input" /></label>
        <label><span className="display text-xs font-semibold tracking-wider text-ink-2 block">Season</span><input name="year" defaultValue={sp.year ?? ""} className="field-input num w-24" /></label>
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Kind</span>
          <select name="kind" defaultValue={sp.kind ?? ""} className="field-input"><option value="">All</option><option value="SOURCE">Sources</option><option value="NOTE">Notes</option></select>
        </label>
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Confidence</span>
          <select name="confidence" defaultValue={sp.confidence ?? ""} className="field-input">
            <option value="">All</option>
            {CANON_ENUMS.confidence.map((c) => <option key={c} value={c}>{CONFIDENCE_LABEL[c]}</option>)}
          </select>
        </label>
        <button className="btn btn-sm" type="submit">Filter</button>
      </form>
      <table className="agate">
        <thead><tr><th>Season</th><th>Reference</th><th>Relevant to</th><th>Confidence</th></tr></thead>
        <tbody>
          {rows.length === 0 && <EmptyRow cols={4}>No research references{Object.keys(where).length ? " match" : " yet"}.</EmptyRow>}
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="num">{r.seasonYear ?? "—"}</td>
              <td>
                {r.kind === "NOTE" && <Pill>note</Pill>} <Link className="link font-semibold" href={`/admin/research/${r.id}`}>{r.title}</Link>
                <div className="text-xs text-ink-3">{[r.author, r.publisher].filter(Boolean).join(", ")}</div>
              </td>
              <td className="text-xs">
                {[r.race && raceLabel(r.race), r.person && displayName(r.person), r.team?.name, r.manufacturer?.name, r.track?.name, r.divergenceNote && `Decision: ${r.divergenceNote.title}`].filter(Boolean).join(" · ") || "—"}
              </td>
              <td><ConfidencePill confidence={r.confidence} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
