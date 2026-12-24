import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { CanonPill, EmptyRow, PageHeader, Pill } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { humanize } from "@/lib/format";
import { SEASON_REF, SERIES_REF, seriesTag } from "@/lib/series";

export const metadata = { title: "Races" };

const FILTERS: Record<string, { label: string; where: Prisma.RaceWhereInput }> = {
  "no-results": { label: "Completed races without results", where: { status: "COMPLETED", entries: { none: {} } } },
  "no-date": { label: "Races without a date", where: { date: null } },
  "no-layout": { label: "Races without a layout", where: { layoutId: null } },
};

export default async function RacesAdmin({ searchParams }: { searchParams: Promise<{ season?: string; filter?: string }> }) {
  const { season, filter } = await searchParams;
  const seasons = await db.season.findMany({ orderBy: [{ year: "desc" }, { series: { isPremier: "desc" } }], select: { id: true, year: true, series: SERIES_REF } });
  const activeSeason = season ?? (filter ? undefined : seasons[0]?.id);
  const where: Prisma.RaceWhereInput = { ...(activeSeason ? { seasonId: activeSeason } : {}), ...(filter && FILTERS[filter] ? FILTERS[filter].where : {}) };
  const races = await db.race.findMany({
    where,
    orderBy: [{ season: { year: "desc" } }, { season: { series: { isPremier: "desc" } } }, { sequence: "asc" }],
    take: 300,
    include: { season: SEASON_REF, track: { select: { name: true } }, _count: { select: { entries: true } } },
  });

  return (
    <>
      <PageHeader
        title="Races"
        kicker="Competition"
        actions={<Link href={`/admin/races/new${activeSeason ? `?season=${activeSeason}` : ""}`} className="btn">New race</Link>}
      />
      <form className="flex flex-wrap gap-2 mb-4 items-center">
        <select name="season" defaultValue={activeSeason ?? ""} className="field-input max-w-[12rem]">
          <option value="">All seasons</option>
          {seasons.map((s) => <option key={s.id} value={s.id}>{[s.year, seriesTag(s.series)].filter(Boolean).join(" ")}</option>)}
        </select>
        <select name="filter" defaultValue={filter ?? ""} className="field-input max-w-[18rem]">
          <option value="">No filter</option>
          {Object.entries(FILTERS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
        </select>
        <button className="btn btn-secondary">Show</button>
      </form>
      {seasons.length === 0 && <p className="text-sm mb-4">Create a <Link className="link" href="/admin/seasons/new">season</Link> before adding races.</p>}
      <table className="agate">
        <thead><tr><th>Year</th><th className="r">#</th><th className="r">Rd</th><th>Race</th><th>Track</th><th>Date</th><th>Status</th><th className="r">Entries</th><th>Canon</th></tr></thead>
        <tbody>
          {races.length === 0 && <EmptyRow cols={9}>No races match.</EmptyRow>}
          {races.map((r) => (
            <tr key={r.id}>
              <td className="num">{[r.season.year, seriesTag(r.season.series)].filter(Boolean).join(" ")}</td>
              <td className="r text-ink-3">{r.sequence}</td>
              <td className="r">{r.round ?? "—"}</td>
              <td><Link className="link font-semibold" href={`/admin/races/${r.id}`}>{r.name}</Link> {r.type !== "POINTS" && <Pill>{humanize(r.type)}</Pill>}</td>
              <td>{r.track.name}</td>
              <td className="whitespace-nowrap text-xs">{formatPartialDate(r.date, r.datePrecision, "short") ?? "—"}</td>
              <td className="text-xs">{humanize(r.status)}</td>
              <td className="r">{r._count.entries}</td>
              <td><CanonPill status={r.canonStatus} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
