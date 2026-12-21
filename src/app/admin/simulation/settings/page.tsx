import { ActionButton } from "@/components/admin/ActionButton";
import { Planned, SimulatedBanner, StatusPill } from "@/components/admin/simulation";
import { Card, Notice, PageHeader } from "@/components/admin/ui";
import { STALE_AFTER_MS, WORKER_ID } from "@/domain/simulation";
import { db } from "@/lib/db";
import { ATTRIBUTES, NEUTRAL } from "@/simulation/attributes";
import { ERA_SETTINGS } from "@/simulation/era";
import { MODEL_VERSION } from "@/simulation/types";
import { processQueueAction, recoverStaleAction } from "../actions";

export const metadata = { title: "Simulation Settings" };

export default async function SimulationSettingsPage({ searchParams }: { searchParams: Promise<{ recovered?: string }> }) {
  const sp = await searchParams;
  const jobs = await db.simulationJob.groupBy({ by: ["status"], _count: true });
  const running = await db.simulationJob.findMany({ where: { status: "RUNNING" }, select: { id: true, workerId: true, heartbeatAt: true, run: { select: { title: true } } } });
  const groups = [...new Set(ATTRIBUTES.map((a) => `${a.subject}|${a.group}`))];

  return (
    <>
      <PageHeader title="Simulation Settings" kicker="Simulation Center · admin only" back={{ href: "/admin/simulation", label: "Simulation Center" }} />
      <SimulatedBanner />
      {sp.recovered !== undefined && <div className="mb-3"><Notice tone="ok">{sp.recovered} stalled job{sp.recovered === "1" ? "" : "s"} marked failed; retry them from their run pages.</Notice></div>}
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <div className="space-y-6 min-w-0">
          <section>
            <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Model</h2>
            <table className="agate">
              <tbody>
                <tr><th className="text-left w-56">Model version</th><td className="num">{MODEL_VERSION}</td></tr>
                <tr><th className="text-left">Random numbers</th><td className="text-sm">Seeded generator (sfc32 seeded by cyrb128), with an independent stream per race and stage. Same seed + model version + inputs = same result.</td></tr>
                <tr><th className="text-left">Unknown rating</th><td className="text-sm">Neutral value {NEUTRAL}, listed among the run&apos;s simulation assumptions. Never zero.</td></tr>
                <tr><th className="text-left">Points</th><td className="text-sm">The archive&apos;s own points engine, in memory. Simulation results never reach the statistics tables.</td></tr>
                <tr><th className="text-left">External services</th><td className="text-sm">None. No paid API or AI model decides outcomes.</td></tr>
              </tbody>
            </table>
            <p className="text-xs text-ink-3 mt-2">Changing how the engine behaves requires a new model version in code (src/simulation/types.ts), so stored runs stay reproducible. There are no runtime knobs here by design.</p>
          </section>

          <section>
            <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Attribute definitions</h2>
            {groups.map((g) => {
              const [subject, group] = g.split("|");
              return (
                <div key={g} className="mb-4">
                  <h3 className="display font-semibold text-sm mb-1">{subject!.replace("_", " ").toLowerCase()} · {group}</h3>
                  <table className="agate">
                    <thead><tr><th>Key</th><th>Attribute</th><th>1 to 100 means</th><th>Used by model</th></tr></thead>
                    <tbody>
                      {ATTRIBUTES.filter((a) => a.subject === subject && a.group === group).map((a) => (
                        <tr key={a.key}><td className="num text-xs">{a.key}</td><td>{a.label}</td><td className="text-xs">{a.definition}</td><td>{a.used ? "yes" : <span className="text-ink-3">recorded only</span>}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}
          </section>

          <section>
            <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Era setting defaults</h2>
            <table className="agate">
              <thead><tr><th>Setting</th><th>Default when unknown</th><th>Used by model</th></tr></thead>
              <tbody>
                {ERA_SETTINGS.map((d) => <tr key={d.key}><td>{d.label}</td><td className="num">{d.default === null ? "—" : String(d.default)}</td><td>{d.used ? "yes" : <span className="text-ink-3">documentation</span>}</td></tr>)}
              </tbody>
            </table>
          </section>
        </div>

        <div className="space-y-6">
          <Card title="Background processing">
            <p className="text-sm">Simulations run on the server after the request that queued them, or in a separate worker process (<code>npm run sim:worker</code>).</p>
            <ul className="text-xs mt-2 space-y-0.5">
              <li>This server: <span className="num">{WORKER_ID}</span></li>
              <li>A running job with no heartbeat for {STALE_AFTER_MS / 60000} minutes is considered stalled.</li>
              {jobs.map((j) => <li key={j.status}><StatusPill status={j.status} /> {j._count}</li>)}
            </ul>
            {running.length > 0 && (
              <ul className="text-xs mt-2">
                {running.map((r) => <li key={r.id}>{r.run.title} · {r.workerId} · heartbeat {r.heartbeatAt?.toISOString().slice(11, 19) ?? "—"}</li>)}
              </ul>
            )}
            <div className="flex flex-col gap-2 mt-3">
              <ActionButton action={processQueueAction} label="Process queue now" variant="primary" />
              <ActionButton action={recoverStaleAction} label="Recover stalled jobs" variant="secondary" />
            </div>
          </Card>
          <Planned title="Calibration tools">Batch runs of the same race with many seeds, to compare win and failure rates with history. Not built yet.</Planned>
        </div>
      </div>
    </>
  );
}
