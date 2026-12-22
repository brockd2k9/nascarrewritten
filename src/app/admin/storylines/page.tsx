import Link from "next/link";
import { ActionButton } from "@/components/admin/ActionButton";
import { bulkDecideStorylinesAction, writeAllStorylineArticlesAction } from "./actions";
import { BulkDecide, type BulkAction } from "@/components/admin/BulkDecide";

const BULK: BulkAction[] = [
  { value: "APPROVED", label: "Approve", noteRule: "optional", notePlaceholder: "Recorded with every decision" },
  { value: "REJECTED", label: "Reject", noteRule: "required", notePlaceholder: "Why they are rejected" },
];
import type { Prisma } from "@/generated/prisma/client";
import { DecisionPill, STORYLINE_KIND_LABEL } from "@/components/admin/canon";
import { EmptyRow, Notice, PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { CANON_ENUMS } from "@/lib/validation/canon";

export const metadata = { title: "Storylines & Rivalries" };

export default async function StorylineList({ searchParams }: { searchParams: Promise<{ kind?: string; decision?: string; year?: string; bulk?: string }> }) {
  const sp = await searchParams;
  const where: Prisma.StorylineWhereInput = {};
  if ((CANON_ENUMS.storylineKind as string[]).includes(sp.kind ?? "")) where.kind = sp.kind as never;
  if ((CANON_ENUMS.decision as string[]).includes(sp.decision ?? "")) where.decision = sp.decision as never;
  if (sp.year && /^\d{4}$/.test(sp.year)) {
    const y = Number(sp.year);
    where.startYear = { lte: y };
    where.OR = [{ endYear: null }, { endYear: { gte: y } }];
  }
  const rows = await db.storyline.findMany({
    where,
    orderBy: [{ startYear: "asc" }, { title: "asc" }],
    include: {
      links: { where: { OR: [{ personId: { not: null } }, { teamId: { not: null } }] }, take: 6, select: { role: true, person: { select: { firstName: true, lastName: true, suffix: true } }, team: { select: { name: true } } } },
      _count: { select: { beats: true } },
      beats: { orderBy: [{ year: "desc" }, { sortOrder: "desc" }], take: 1, select: { year: true, title: true } },
    },
  });
  const selectable = rows.filter((r) => r.decision === "PROPOSED").length;
  return (
    <>
      <PageHeader title="Storylines & Rivalries" kicker="Canon across seasons · admin only" actions={<div className="flex gap-2"><ActionButton action={writeAllStorylineArticlesAction} label="Write news for approved storylines" variant="secondary" /><Link href="/admin/storylines/new" className="btn">New storyline</Link></div>} />
      <div className="mb-4 max-w-3xl">
        <Notice>
          Threads that run from one season into the next: rivalries, careers and team fortunes, and news developments such as ownership, sponsorship and entries
          or exits. Each development is a beat tied to the race or text that documents it. Approved simulations also form storylines (first wins, titles, close title fights, dominant seasons, on-track rivals) and propose beats for existing ones. A proposal is not canon. An approved storyline appears in the public news as a feature article. The
          continuity checker points out an open thread that the next season&apos;s plan does not address; it never writes the next chapter.
        </Notice>
      </div>
      <form className="flex flex-wrap items-end gap-3 mb-3 text-sm" method="get">
        <label><span className="display text-xs font-semibold tracking-wider text-ink-2 block">Running in</span><input name="year" defaultValue={sp.year ?? ""} className="field-input num w-24" /></label>
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Kind</span>
          <select name="kind" defaultValue={sp.kind ?? ""} className="field-input"><option value="">All</option>{CANON_ENUMS.storylineKind.map((k) => <option key={k} value={k}>{STORYLINE_KIND_LABEL[k]}</option>)}</select>
        </label>
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Decision</span>
          <select name="decision" defaultValue={sp.decision ?? ""} className="field-input"><option value="">All</option>{CANON_ENUMS.decision.map((k) => <option key={k} value={k}>{k.toLowerCase()}</option>)}</select>
        </label>
        <button className="btn btn-sm" type="submit">Filter</button>
      </form>
      {sp.bulk && <div role="status" className="mb-3 border-l-4 border-ok bg-ok/10 px-3 py-2 text-sm">{sp.bulk}</div>}
      <BulkDecide action={bulkDecideStorylinesAction} actions={BULK} noun={["storyline", "storylines"]} selectable={selectable}>
      <table className="agate" aria-label="Storylines">
        <thead><tr><th className="w-8"><span className="sr-only">Select</span></th><th>Years</th><th>Storyline</th><th>Kind</th><th>Involves</th><th>Latest beat</th><th>Decision</th></tr></thead>
        <tbody>
          {rows.length === 0 && <EmptyRow cols={7}>No storylines{Object.keys(where).length ? " match" : " yet"}.</EmptyRow>}
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.decision === "PROPOSED" && <input type="checkbox" name="ids" value={r.id} aria-label={`Select: ${r.title}`} />}</td>
              <td className="num whitespace-nowrap">{r.startYear}–{r.endYear ?? "open"}</td>
              <td><Link className="link font-semibold" href={`/admin/storylines/${r.id}`}>{r.title}</Link>{r.sourceRunId && <span className="text-xs text-ink-3"> · formed by a simulation</span>}</td>
              <td className="text-xs">{STORYLINE_KIND_LABEL[r.kind]}</td>
              <td className="text-xs">{r.links.map((l) => (l.person ? displayName(l.person) : l.team?.name)).filter(Boolean).join(", ") || "—"}</td>
              <td className="text-xs">{r.beats[0] ? `${r.beats[0].year}: ${r.beats[0].title}` : "—"} {r._count.beats > 1 && <span className="text-ink-3">({r._count.beats} beats)</span>}</td>
              <td><DecisionPill decision={r.decision} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      </BulkDecide>
    </>
  );
}
