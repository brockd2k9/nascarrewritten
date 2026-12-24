import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyRow, PageHeader, SavedNotice } from "@/components/admin/ui";
import { rideLabel, seasonRides } from "@/domain/season-rides";
import { db } from "@/lib/db";

export const metadata = { title: "Drivers, Numbers & Teams" };

export default async function SeasonDriversPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; saved?: string }> }) {
  const [{ id }, { q, saved }] = await Promise.all([params, searchParams]);
  const season = await db.season.findUnique({ where: { id }, select: { year: true } });
  if (!season) notFound();
  const find = (q ?? "").trim().toLowerCase();
  const all = await seasonRides(id);
  const drivers = all.filter((d) => !find || d.name.toLowerCase().includes(find) || d.rides.some((r) => r.teamName?.toLowerCase().includes(find) || (r.carNumber && r.carNumber === find.replace(/^#/, ""))));
  return (
    <>
      <PageHeader title={`${season.year} Drivers, Numbers & Teams`} kicker="Season" back={{ href: `/admin/seasons/${id}`, label: `${season.year} Season` }} />
      <SavedNotice saved={saved} />
      <p className="text-sm text-ink-2 mb-4 max-w-prose">Every driver entered this season. Choose one to change their car number, team or make for the whole season at once, or to remove them from the season or a race.</p>
      <form method="get" className="flex items-end gap-2 mb-4">
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Driver, team or number</span>
          <input name="q" defaultValue={q ?? ""} className="field-input" />
        </label>
        <button className="btn btn-sm" type="submit">Find</button>
      </form>
      <div className="overflow-x-auto">
      <table className="agate" aria-label="Drivers this season">
        <thead><tr><th>Driver</th><th className="r">Races</th><th>Number and team</th><th>Make</th><th /></tr></thead>
        <tbody>
          {drivers.length === 0 && <EmptyRow cols={5}>{all.length ? "No driver matches." : "No drivers are entered this season yet."}</EmptyRow>}
          {drivers.map((d) => (
            <tr key={d.id}>
              <td><Link className="link font-semibold" href={`/admin/seasons/${id}/drivers/${d.id}`}>{d.name}</Link></td>
              <td className="r">{d.entries.length}</td>
              <td className="text-sm">{d.rides.map((r) => <div key={r.key}>{rideLabel(r)}</div>)}</td>
              <td className="text-xs">{[...new Set(d.rides.flatMap((r) => [...r.makes]))].join(", ") || "—"}</td>
              <td><Link className="link text-xs" href={`/admin/seasons/${id}/drivers/${d.id}`}>Change or remove</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </>
  );
}
