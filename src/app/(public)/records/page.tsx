import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { db } from "@/lib/db";
import { RefCollector } from "@/lib/queries/stats";
import { visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";
import { getAllSeries } from "@/lib/queries/public";
import { parseSeriesScope, rerank, seriesInScope, seriesLabel, type SeriesScope } from "@/lib/series";
import { SeriesTabs } from "@/components/public/SeriesTabs";
import { RECORD_DEFS } from "@/stats/records";
import { RecordBook, type BookRecord } from "./RecordBook";

export const metadata = { title: "Record Book" };

const SCOPE_LABEL: Record<SeriesScope, string> = { cup: "All-time Cup Series", gn: "All-time Grand National Series", all: "All series, each figure from one series" };

export default async function RecordsPage({ searchParams }: { searchParams: Promise<{ series?: string }> }) {
  const u = await getUniverse();
  const scope = parseSeriesScope((await searchParams).series);
  const all = await getAllSeries();
  const inScope = seriesInScope(all, scope);
  const ids = inScope.map((s) => s.id);
  const label = new Map(all.map((s) => [s.id, seriesLabel(s)]));
  const [rows, tracks] = await Promise.all([
    db.recordEntry.findMany({ where: { seriesId: { in: ids }, trackId: null, layoutId: null, period: "ALL" }, orderBy: [{ recordKey: "asc" }, { rank: "asc" }, { subjectId: "asc" }] }),
    db.track.findMany({ where: visible.track(u), select: { id: true, name: true, slug: true }, orderBy: { name: "asc" } }),
  ]);
  const trackIdsWithRecords = new Set((await db.recordEntry.findMany({ where: { seriesId: { in: ids }, trackId: { not: null } }, distinct: ["trackId"], select: { trackId: true } })).map((r) => r.trackId));
  const refs = new RefCollector();
  for (const r of rows) refs.add(r.subjectType, r.subjectId).add("RACE", r.raceId).add("SEASON", r.seasonId);
  const ref = await refs.resolve();

  const records: BookRecord[] = RECORD_DEFS.filter((d) => d.scope === "GLOBAL")
    .map((d) => ({
      key: d.key,
      title: d.title,
      group: d.group,
      unit: d.unit,
      minimum: d.minimum ?? null,
      lowerIsBetter: !!d.lowerIsBetter,
      rows: (() => {
        const list = rows
          .filter((r) => r.recordKey === d.key)
          .map((r) => {
            const holder = ref(r.subjectType, r.subjectId);
            const ctx = r.raceId && r.subjectType !== "RACE" ? ref("RACE", r.raceId) : r.seasonId && r.subjectType !== "SEASON" ? ref("SEASON", r.seasonId) : null;
            return { id: r.id, rank: r.rank, value: Number(r.value), display: r.display, holder, context: ctx, subjectType: r.subjectType, series: label.get(r.seriesId) ?? null };
          });
        return inScope.length > 1 ? rerank(list, !!d.lowerIsBetter) : list;
      })(),
    }))
    .filter((r) => r.rows.length > 0);

  return (
    <>
      <SectionHeading as="h1" kicker={SCOPE_LABEL[scope]}>Record Book</SectionHeading>
      <SeriesTabs
        label="Record Book series"
        current={scope}
        tabs={[{ value: "cup", label: "Cup Series" }, ...(all.some((s) => !s.isPremier) ? [{ value: "gn", label: "Grand National" }, { value: "all", label: "All Series" }] : [])]}
        href={(k) => (k === "cup" ? "/records" : `/records?series=${k}`)}
      />
      {scope === "all" && (
        <p className="mb-3 text-sm text-ink-2 max-w-prose" data-testid="all-series-note">
          All Series lists each series&apos; record holders side by side. Every figure comes from one series, named in the Series column; no figures from different series
          are added together.
        </p>
      )}
      <p className="-mt-1 mb-6 text-sm text-ink-2 max-w-prose">
        Every record is calculated by the archive from published official results. Ties share a rank. Records that depend on
        figures not always recorded — laps led, cautions, prize money — count only races where the figure is known.
      </p>
      {records.length === 0 ? (
        <EmptyState title="No records can be calculated yet.">Records appear as official race results are published in the archive.</EmptyState>
      ) : (
        <RecordBook records={records} showSeries={inScope.length > 1} />
      )}
      {trackIdsWithRecords.size > 0 && (
        <section className="mt-10">
          <SectionHeading>Track Records</SectionHeading>
          <p className="text-sm mb-2 text-ink-2">Records at each track, by configuration and by decade, are kept on the track pages.</p>
          <ul className="columns-2 sm:columns-3 text-sm">
            {tracks.filter((t) => trackIdsWithRecords.has(t.id)).map((t) => (
              <li key={t.id}><Link className="link" href={`/tracks/${t.slug}${scope === "gn" ? "?series=gn" : ""}`}>{t.name}</Link></li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
