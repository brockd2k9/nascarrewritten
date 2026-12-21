import Link from "next/link";
import { SimulatedBanner } from "@/components/admin/simulation";
import { EmptyRow, Notice, PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { getUniverse } from "@/lib/universe";
import { ERA_SETTINGS, type EraSettings } from "@/simulation/era";

export const metadata = { title: "Historical Eras" };

export default async function ErasPage() {
  const u = await getUniverse();
  const eras = await db.simEra.findMany({ orderBy: { startYear: "asc" } });
  const used = ERA_SETTINGS.filter((s) => s.used);
  const covered = new Set<number>();
  for (const e of eras) for (let y = e.startYear; y <= e.endYear; y++) covered.add(y);
  const gaps: number[] = [];
  for (let y = 1948; y <= u.currentYear; y++) if (!covered.has(y)) gaps.push(y);
  const ranges = gaps.reduce<[number, number][]>((acc, y) => {
    const last = acc[acc.length - 1];
    if (last && last[1] === y - 1) last[1] = y;
    else acc.push([y, y]);
    return acc;
  }, []);

  return (
    <>
      <PageHeader title="Historical Eras" kicker="Simulation Center · admin only" back={{ href: "/admin/simulation", label: "Simulation Center" }} actions={<Link className="btn" href="/admin/simulation/eras/new">New era</Link>} />
      <SimulatedBanner>Era settings describe how racing worked in a span of seasons, for the simulator only. Unknown settings stay unknown.</SimulatedBanner>
      {ranges.length > 0 && (
        <div className="mb-4 max-w-3xl">
          <Notice tone="warn">Seasons without an era (the model&apos;s defaults are used and listed as assumptions): {ranges.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(", ")}.</Notice>
        </div>
      )}
      <table className="agate" aria-label="Eras">
        <thead><tr><th>Seasons</th><th>Era</th><th>Settings known</th><th>Model settings unknown</th></tr></thead>
        <tbody>
          {eras.length === 0 && <EmptyRow cols={4}>No eras yet.</EmptyRow>}
          {eras.map((e) => {
            const s = e.settings as EraSettings;
            const known = Object.values(s).filter((v) => v.value !== null).length;
            const unknown = used.filter((d) => s[d.key]?.value == null);
            return (
              <tr key={e.id}>
                <td className="num">{e.startYear}–{e.endYear}</td>
                <td><Link className="link font-semibold" href={`/admin/simulation/eras/${e.id}`}>{e.name}</Link></td>
                <td className="num">{known} of {ERA_SETTINGS.length}</td>
                <td className="text-xs">{unknown.map((d) => d.label).join(", ") || "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
