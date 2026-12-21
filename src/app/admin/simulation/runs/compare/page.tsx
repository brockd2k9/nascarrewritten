import Link from "next/link";
import { SimulatedBanner } from "@/components/admin/simulation";
import { EmptyRow, Notice, PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";
import type { SimulationReport } from "@/simulation/run";

export const metadata = { title: "Compare Simulations" };

export default async function ComparePage({ searchParams }: { searchParams: Promise<{ a?: string; b?: string }> }) {
  const sp = await searchParams;
  const options = await db.simulationRun.findMany({
    where: { resultChecksum: { not: null } },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, title: true, seed: true, seasonYear: true, status: true },
  });
  const [a, b] = await Promise.all(
    [sp.a, sp.b].map((id) => (id ? db.simulationRun.findUnique({ where: { id }, select: { id: true, title: true, seed: true, modelVersion: true, inputChecksum: true, resultChecksum: true, report: true } }) : null)),
  );
  const ra = a?.report as unknown as SimulationReport | null | undefined;
  const rb = b?.report as unknown as SimulationReport | null | undefined;

  type Row = { name: string; pa: number | null; pb: number | null; ptsA: number | null; ptsB: number | null; winsA: number; winsB: number };
  const rows = new Map<string, Row>();
  const keyOf = (s: { driverId: string | null; name: string }) => s.driverId ?? `name:${s.name}`;
  for (const s of ra?.driverStandings ?? []) rows.set(keyOf(s), { name: s.name, pa: s.position, pb: null, ptsA: s.points, ptsB: null, winsA: s.wins, winsB: 0 });
  for (const s of rb?.driverStandings ?? []) {
    const r = rows.get(keyOf(s)) ?? { name: s.name, pa: null, pb: null, ptsA: null, ptsB: null, winsA: 0, winsB: 0 };
    Object.assign(r, { pb: s.position, ptsB: s.points, winsB: s.wins });
    rows.set(keyOf(s), r);
  }
  const list = [...rows.values()].sort((x, y) => (x.pa ?? 999) - (y.pa ?? 999) || (x.pb ?? 999) - (y.pb ?? 999));
  const winners = (r: SimulationReport | null | undefined) => new Map((r?.races ?? []).map((race) => [race.key, { name: race.name, winner: race.results.find((c) => c.key === race.winnerKey)?.driverName ?? "—" }]));
  const wa = winners(ra);
  const wb = winners(rb);
  const raceKeys = [...new Set([...wa.keys(), ...wb.keys()])];
  const pick = (name: string, value?: string) => (
    <label>
      <span className="display text-xs font-semibold tracking-wider text-ink-2 block">{name}</span>
      <select name={name.toLowerCase()} defaultValue={value ?? ""} className="field-input max-w-md">
        <option value="">—</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.seasonYear} · {o.title} · {o.seed}</option>)}
      </select>
    </label>
  );

  return (
    <>
      <PageHeader title="Compare Simulations" kicker="Simulation Center · admin only" back={{ href: "/admin/simulation/runs", label: "Simulation History" }} />
      <SimulatedBanner />
      <form method="get" className="flex flex-wrap items-end gap-3 mb-4 text-sm">
        {pick("A", sp.a)}
        {pick("B", sp.b)}
        <button className="btn btn-sm" type="submit">Compare</button>
      </form>
      {a && b && ra && rb ? (
        <div className="space-y-6">
          <Notice>
            {a.inputChecksum === b.inputChecksum ? "Same inputs" : "Different inputs"} · {a.seed === b.seed ? "same seed" : "different seeds"} · {a.modelVersion === b.modelVersion ? "same model" : "different models"} ·{" "}
            {a.resultChecksum === b.resultChecksum ? <strong>identical results</strong> : "results differ"}.
          </Notice>
          <table className="agate" aria-label="Standings compared">
            <thead><tr><th>Driver</th><th><Link className="link" href={`/admin/simulation/runs/${a.id}`}>A</Link> pos</th><th>A pts</th><th>A wins</th><th><Link className="link" href={`/admin/simulation/runs/${b.id}`}>B</Link> pos</th><th>B pts</th><th>B wins</th><th>Change</th></tr></thead>
            <tbody>
              {list.length === 0 && <EmptyRow cols={8}>No standings.</EmptyRow>}
              {list.map((r, i) => (
                <tr key={i}>
                  <td>{r.name}</td>
                  <td className="num">{r.pa ?? "—"}</td><td className="num">{r.ptsA ?? "—"}</td><td className="num">{r.winsA || ""}</td>
                  <td className="num">{r.pb ?? "—"}</td><td className="num">{r.ptsB ?? "—"}</td><td className="num">{r.winsB || ""}</td>
                  <td className="num">{r.pa != null && r.pb != null && r.pa !== r.pb ? (r.pb < r.pa ? `▲${r.pa - r.pb}` : `▼${r.pb - r.pa}`) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="agate" aria-label="Winners compared">
            <thead><tr><th>Race</th><th>A winner</th><th>B winner</th></tr></thead>
            <tbody>
              {raceKeys.map((k) => (
                <tr key={k}><td>{k} · {wa.get(k)?.name ?? wb.get(k)?.name}</td><td>{wa.get(k)?.winner ?? "—"}</td><td className={wa.get(k)?.winner !== wb.get(k)?.winner ? "font-semibold" : ""}>{wb.get(k)?.winner ?? "—"}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-ink-3">Choose two completed simulations.</p>
      )}
    </>
  );
}
