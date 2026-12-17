import Link from "next/link";
import { EmptyRow, PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { describeRules, normalizeRules } from "@/stats/rules";

export const metadata = { title: "Points Systems" };

export default async function PointsSystemsList() {
  const systems = await db.pointsSystem.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { driverSeasons: true, ownerSeasons: true, raceOverrides: true } } },
  });
  return (
    <>
      <PageHeader title="Points Systems" kicker="Competition" actions={<Link href="/admin/points-systems/new" className="btn">New points system</Link>} />
      <p className="text-sm text-ink-3 mb-4 max-w-3xl">
        Championship standings are always calculated from race results and the points system assigned to each season (or
        overridden for a single race). Points systems are data — create one per historical scoring era.
      </p>
      <table className="agate">
        <thead><tr><th>Name</th><th>Rules</th><th className="r">Seasons</th><th className="r">Race overrides</th></tr></thead>
        <tbody>
          {systems.length === 0 && <EmptyRow cols={4}>No points systems yet.</EmptyRow>}
          {systems.map((s) => {
            let summary: string;
            try {
              summary = describeRules(normalizeRules(s.kind, s.rules)).join(" ");
            } catch {
              summary = "Invalid rules — open and re-save.";
            }
            return (
              <tr key={s.id}>
                <td><Link className="link font-semibold" href={`/admin/points-systems/${s.id}`}>{s.name}</Link></td>
                <td className="text-xs text-ink-2 max-w-xl">{summary}</td>
                <td className="r">{s._count.driverSeasons + s._count.ownerSeasons}</td>
                <td className="r">{s._count.raceOverrides}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
