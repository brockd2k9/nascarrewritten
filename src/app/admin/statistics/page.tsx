import { ActionButton } from "@/components/admin/ActionButton";
import { Card, EmptyRow, Notice, PageHeader, Pill } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { ENGINE_VERSION } from "@/stats/engine";
import { rebuildAction, verifyAction } from "./actions";
import { VerifyPanel } from "./VerifyPanel";

export const metadata = { title: "Statistics Engine" };

export default async function StatisticsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const [runs, counts] = await Promise.all([
    db.statsRun.findMany({ orderBy: { startedAt: "desc" }, take: 15 }),
    Promise.all([db.entryStat.count(), db.statLine.count(), db.standingsRow.count(), db.recordEntry.count()]),
  ]);
  return (
    <>
      <PageHeader title="Statistics Engine" kicker="System" />
      {saved && <div className="mb-4"><Notice tone="ok">All statistics were recalculated.</Notice></div>}
      <p className="text-sm text-ink-2 max-w-3xl mb-6">
        Every statistic, standing and record on the site is calculated by one engine (version {ENGINE_VERSION}) from the published race results. It runs
        automatically, in the same transaction, whenever published data changes. Use these tools after changing engine definitions or to audit the stored
        numbers. The same operations are available from the command line: <code>npm run stats:rebuild</code> and <code>npm run stats:verify</code>.
      </p>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Rebuild">
          <p className="text-sm mb-3">Recalculate everything from scratch in one transaction. If anything fails, nothing changes.</p>
          <ActionButton action={rebuildAction} label="Rebuild all statistics" variant="primary" confirm="Recalculate every statistic now?" />
          <p className="text-xs text-ink-3 mt-3">
            Stored: {counts[0]} entry facts · {counts[1]} stat lines · {counts[2]} standings rows · {counts[3]} record-book lines.
          </p>
        </Card>
        <Card title="Verify">
          <p className="text-sm mb-3">Recalculate in memory and compare with what is stored, without changing anything.</p>
          <VerifyPanel action={verifyAction} />
        </Card>
      </div>
      <div className="mt-6">
        <Card title="Recent Runs">
          <table className="agate">
            <thead><tr><th>Started</th><th>Status</th><th>Trigger</th><th>Engine</th><th className="r">Races</th><th className="r">Lines</th><th className="r">ms</th></tr></thead>
            <tbody>
              {runs.length === 0 && <EmptyRow cols={7}>No runs yet.</EmptyRow>}
              {runs.map((r) => {
                const s = (r.summary ?? {}) as { races?: number; statLines?: number; ms?: number };
                return (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap text-xs">{r.startedAt.toISOString().replace("T", " ").slice(0, 19)}</td>
                    <td><Pill tone={r.status === "SUCCEEDED" ? "ok" : r.status === "FAILED" ? "bad" : "muted"}>{r.status.toLowerCase()}</Pill></td>
                    <td className="text-xs max-w-md truncate" title={r.error ?? r.trigger}>{r.trigger}</td>
                    <td className="text-xs">{r.engineVersion}</td>
                    <td className="r">{s.races ?? "—"}</td>
                    <td className="r">{s.statLines ?? "—"}</td>
                    <td className="r">{s.ms ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      </div>
    </>
  );
}
