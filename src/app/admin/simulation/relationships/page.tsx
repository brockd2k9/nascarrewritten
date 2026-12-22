import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { BasisPill, SimulatedBanner, StatusPill } from "@/components/admin/simulation";
import { EmptyRow, Notice, PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { RELATIONSHIP_LABEL } from "@/simulation/relationships";
import { BulkDecide, type BulkAction } from "@/components/admin/BulkDecide";
import { bulkDecideRelationshipsAction } from "../actions";

const BULK: BulkAction[] = [
  { value: "APPROVED", label: "Approve", noteRule: "required for alternate history", notePlaceholder: "Why they belong in the universe (recorded with each)" },
  { value: "REJECTED", label: "Reject", noteRule: "required", notePlaceholder: "Why they are rejected" },
];

export const metadata = { title: "Driver Relationships" };

const DECISIONS = ["PROPOSED", "APPROVED", "REJECTED"] as const;

export default async function RelationshipsPage({ searchParams }: { searchParams: Promise<{ decision?: string; year?: string; bulk?: string }> }) {
  const sp = await searchParams;
  const where: Prisma.DriverRelationshipWhereInput = {};
  if ((DECISIONS as readonly string[]).includes(sp.decision ?? "")) where.decision = sp.decision as never;
  if (sp.year && /^\d{4}$/.test(sp.year)) {
    const y = Number(sp.year);
    where.startYear = { lte: y };
    where.OR = [{ endYear: null }, { endYear: { gte: y } }];
  }
  const rows = await db.driverRelationship.findMany({
    where,
    orderBy: [{ startYear: "asc" }],
    include: {
      driverA: { select: { firstName: true, lastName: true, suffix: true } },
      driverB: { select: { firstName: true, lastName: true, suffix: true } },
      _count: { select: { events: true, research: true } },
    },
  });

  const selectable = rows.filter((r) => r.decision === "PROPOSED").length;
  return (
    <>
      <PageHeader title="Driver Relationships" kicker="Simulation Center · admin only" back={{ href: "/admin/simulation", label: "Simulation Center" }} actions={<Link className="btn" href="/admin/simulation/relationships/new">Propose relationship</Link>} />
      <SimulatedBanner>Relationships shape simulated racing behavior (aggression and contact risk) only when approved and active. They never force an incident.</SimulatedBanner>
      <div className="mb-4 max-w-3xl">
        <Notice>
          A relationship between real people must be supported by research, or explicitly approved as an alternate-history development. Proposals, including
          those suggested by the simulator, have no effect until approved. Rivalries between teams or owners are organizational, not personal: record them as{" "}
          <Link className="link" href="/admin/storylines">storylines</Link>.
        </Notice>
      </div>
      <form className="flex flex-wrap items-end gap-3 mb-3 text-sm" method="get">
        <label><span className="display text-xs font-semibold tracking-wider text-ink-2 block">In force in</span><input name="year" defaultValue={sp.year ?? ""} className="field-input num w-24" /></label>
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Decision</span>
          <select name="decision" defaultValue={sp.decision ?? ""} className="field-input"><option value="">All</option>{DECISIONS.map((d) => <option key={d} value={d}>{d.toLowerCase()}</option>)}</select>
        </label>
        <button className="btn btn-sm" type="submit">Filter</button>
      </form>
      {sp.bulk && <div role="status" className="mb-3 border-l-4 border-ok bg-ok/10 px-3 py-2 text-sm">{sp.bulk}</div>}
      <BulkDecide action={bulkDecideRelationshipsAction} actions={BULK} noun={["relationship", "relationships"]} selectable={selectable}>
      <table className="agate" aria-label="Driver relationships">
        <thead><tr><th className="w-8"><span className="sr-only">Select</span></th><th>Seasons</th><th>Drivers</th><th>Type</th><th>Basis</th><th>Tension</th><th>Respect</th><th>Events</th><th>Sources</th><th>Decision</th><th>Status</th></tr></thead>
        <tbody>
          {rows.length === 0 && <EmptyRow cols={11}>No relationships{Object.keys(where).length ? " match" : " yet"}.</EmptyRow>}
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.decision === "PROPOSED" && <input type="checkbox" name="ids" value={r.id} aria-label={`Select: ${displayName(r.driverA)} – ${displayName(r.driverB)}`} />}</td>
              <td className="num whitespace-nowrap">{r.startYear}–{r.endYear ?? ""}</td>
              <td><Link className="link font-semibold" href={`/admin/simulation/relationships/${r.id}`}>{displayName(r.driverA)} {r.mutual ? "–" : "→"} {displayName(r.driverB)}</Link></td>
              <td className="text-xs">{r.type === "OTHER" ? r.customType : RELATIONSHIP_LABEL[r.type]}</td>
              <td><BasisPill basis={r.basis} /></td>
              <td className="num">{r.tension ?? "—"}</td>
              <td className="num">{r.respect ?? "—"}</td>
              <td className="num">{r._count.events || ""}</td>
              <td className="num">{r._count.research || ""}</td>
              <td><StatusPill status={r.decision} /></td>
              <td>{r.decision === "APPROVED" && <StatusPill status={r.status} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </BulkDecide>
    </>
  );
}
