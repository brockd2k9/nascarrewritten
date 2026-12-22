import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { SimulatedBanner, StatusPill, label } from "@/components/admin/simulation";
import { EmptyRow, Notice, PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { bulkDecideConsequencesAction } from "../actions";
import { BulkDecide, type BulkAction } from "@/components/admin/BulkDecide";

export const metadata = { title: "Consequence Review" };

const BULK: BulkAction[] = [
  { value: "APPROVE", label: "Approve", noteRule: "optional", notePlaceholder: "Recorded with every decision" },
  { value: "REJECT", label: "Reject", noteRule: "required", notePlaceholder: "Why they are rejected" },
  { value: "DEFER", label: "Defer", noteRule: "required", notePlaceholder: "Why, and until when" },
  { value: "REQUEST_RESEARCH", label: "Request research", noteRule: "required", notePlaceholder: "What research is needed" },
];
const OPEN = ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"];
const STATUSES = ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED", "APPROVED", "REJECTED"] as const;

export default async function ConsequencesPage({ searchParams }: { searchParams: Promise<{ status?: string; year?: string; bulk?: string }> }) {
  const sp = await searchParams;
  const where: Prisma.ConsequenceProposalWhereInput = {};
  if ((STATUSES as readonly string[]).includes(sp.status ?? "")) where.status = sp.status as never;
  else if (sp.status !== "ALL") where.status = { in: ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"] };
  if (sp.year && /^\d{4}$/.test(sp.year)) where.affectedYears = { has: Number(sp.year) };
  const rows = await db.consequenceProposal.findMany({
    where,
    orderBy: [{ seasonYear: "asc" }, { createdAt: "asc" }],
    take: 300,
    include: {
      run: { select: { id: true, title: true, status: true } },
      person: { select: { firstName: true, lastName: true, suffix: true } },
      person2: { select: { firstName: true, lastName: true, suffix: true } },
    },
  });
  const selectable = rows.filter((r) => OPEN.includes(r.status)).length;
  return (
    <>
      <PageHeader title="Consequence Review" kicker="Simulation Center · admin only" back={{ href: "/admin/simulation", label: "Simulation Center" }} actions={<Link className="btn" href="/admin/simulation/consequences/new">Record a consequence</Link>} />
      <SimulatedBanner>Nothing here changes canon until it is approved. Approval is recorded in the change history; archive-level developments go to the canon workflow as proposed decisions.</SimulatedBanner>
      <div className="mb-4 max-w-3xl">
        <Notice>
          A proposal from a simulation can be approved only after that simulation has been reviewed and approved. Locked or completed seasons block approval.
          The simulator only identifies <em>potential</em> consequences; it never applies one by itself.
        </Notice>
      </div>
      <form className="flex flex-wrap items-end gap-3 mb-3 text-sm" method="get">
        <label><span className="display text-xs font-semibold tracking-wider text-ink-2 block">Season</span><input name="year" defaultValue={sp.year ?? ""} className="field-input num w-24" /></label>
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Status</span>
          <select name="status" defaultValue={sp.status ?? ""} className="field-input"><option value="">Open</option><option value="ALL">All</option>{STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
        </label>
        <button className="btn btn-sm" type="submit">Filter</button>
      </form>
      {sp.bulk && <div role="status" className="mb-3 border-l-4 border-ok bg-ok/10 px-3 py-2 text-sm">{sp.bulk}</div>}
      <BulkDecide action={bulkDecideConsequencesAction} actions={BULK} noun={["proposal", "proposals"]} selectable={selectable}>
      <table className="agate" aria-label="Consequence proposals">
        <thead><tr><th className="w-8"><span className="sr-only">Select</span></th><th>Seasons</th><th>Proposal</th><th>Kind</th><th>Involves</th><th>From</th><th>Status</th></tr></thead>
        <tbody>
          {rows.length === 0 && <EmptyRow cols={7}>Nothing to review.</EmptyRow>}
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{OPEN.includes(r.status) && <input type="checkbox" name="ids" value={r.id} aria-label={`Select: ${r.title}`} />}</td>
              <td className="num">{r.affectedYears.join(", ")}</td>
              <td><Link className="link font-semibold" href={`/admin/simulation/consequences/${r.id}`}>{r.title}</Link></td>
              <td className="text-xs">{label(r.kind)}</td>
              <td className="text-xs">{[r.person, r.person2].filter((p) => !!p).map((p) => displayName(p!)).join(" – ") || "—"}</td>
              <td className="text-xs">{r.run ? <><Link className="link" href={`/admin/simulation/runs/${r.run.id}`}>{r.run.title}</Link> <StatusPill status={r.run.status} /></> : "administrator"}</td>
              <td><StatusPill status={r.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      </BulkDecide>
    </>
  );
}
