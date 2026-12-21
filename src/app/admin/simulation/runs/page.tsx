import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { ActionButton } from "@/components/admin/ActionButton";
import { ProgressBar, SimulatedBanner, StatusPill, label } from "@/components/admin/simulation";
import { EmptyRow, Notice, PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { processQueueAction } from "../actions";

export const metadata = { title: "Simulation History" };

const STATUSES = ["DRAFT", "RUNNING", "COMPLETED", "FAILED", "AWAITING_REVIEW", "APPROVED", "REJECTED", "ARCHIVED"] as const;

export default async function RunsPage({ searchParams }: { searchParams: Promise<{ status?: string; type?: string; year?: string; queued?: string }> }) {
  const sp = await searchParams;
  const where: Prisma.SimulationRunWhereInput = {};
  if ((STATUSES as readonly string[]).includes(sp.status ?? "")) where.status = sp.status as never;
  else where.status = { not: "ARCHIVED" };
  if (sp.type === "RACE" || sp.type === "SEASON") where.type = sp.type;
  if (sp.year && /^\d{4}$/.test(sp.year)) where.seasonYear = Number(sp.year);
  const runs = await db.simulationRun.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true, title: true, type: true, status: true, seasonYear: true, seed: true, modelVersion: true, createdAt: true, reproducedFromId: true,
      job: { select: { status: true, progress: true, total: true } },
      createdBy: { select: { name: true } },
      _count: { select: { consequences: true } },
    },
  });
  const queued = await db.simulationJob.count({ where: { status: "QUEUED" } });

  return (
    <>
      <PageHeader
        title="Simulation History"
        kicker="Simulation Center · admin only"
        back={{ href: "/admin/simulation", label: "Simulation Center" }}
        actions={<><Link className="btn btn-secondary" href="/admin/simulation/runs/compare">Compare runs</Link>{queued > 0 && <ActionButton action={processQueueAction} label={`Process queue (${queued})`} variant="primary" />}</>}
      />
      <SimulatedBanner>Runs are never deleted. Archive a run to take it out of this list; rejected and archived runs never affect statistics (no simulation does).</SimulatedBanner>
      {sp.queued && <div className="mb-3"><Notice tone="ok">The queue is being processed on the server.</Notice></div>}
      <form className="flex flex-wrap items-end gap-3 mb-3 text-sm" method="get">
        <label><span className="display text-xs font-semibold tracking-wider text-ink-2 block">Season</span><input name="year" defaultValue={sp.year ?? ""} className="field-input num w-24" /></label>
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Type</span>
          <select name="type" defaultValue={sp.type ?? ""} className="field-input"><option value="">All</option><option value="RACE">Race</option><option value="SEASON">Season</option></select>
        </label>
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Status</span>
          <select name="status" defaultValue={sp.status ?? ""} className="field-input"><option value="">All but archived</option>{STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
        </label>
        <button className="btn btn-sm" type="submit">Filter</button>
      </form>
      <table className="agate" aria-label="Simulation runs">
        <thead><tr><th>Started</th><th>Simulation</th><th>Type</th><th>Season</th><th>Seed</th><th>Model</th><th>By</th><th>Proposals</th><th>Status</th></tr></thead>
        <tbody>
          {runs.length === 0 && <EmptyRow cols={9}>No simulations{sp.status || sp.type || sp.year ? " match" : " yet"}.</EmptyRow>}
          {runs.map((r) => (
            <tr key={r.id}>
              <td className="num text-xs whitespace-nowrap">{r.createdAt.toISOString().slice(0, 16).replace("T", " ")}</td>
              <td>
                <Link className="link font-semibold" href={`/admin/simulation/runs/${r.id}`}>{r.title}</Link>
                {r.reproducedFromId && <span className="text-xs text-ink-3"> (reproduction)</span>}
              </td>
              <td className="text-xs">{r.type.toLowerCase()}</td>
              <td className="num">{r.seasonYear}</td>
              <td className="num text-xs">{r.seed}</td>
              <td className="num text-xs">{r.modelVersion}</td>
              <td className="text-xs">{r.createdBy?.name ?? "—"}</td>
              <td className="num">{r._count.consequences || "—"}</td>
              <td>
                <StatusPill status={r.status} />
                {r.job && (r.job.status === "QUEUED" || r.job.status === "RUNNING") && <ProgressBar value={r.job.progress} total={r.job.total} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
