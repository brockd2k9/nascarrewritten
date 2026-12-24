import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { db } from "@/lib/db";
import { RefCollector } from "@/lib/queries/stats";
import { visible } from "@/lib/queries/visibility";
import { seriesWhere, type SeriesKind } from "@/lib/series";
import { getUniverse } from "@/lib/universe";
import { RECORD_DEFS } from "@/stats/records";
import { RecordBook, type BookRecord } from "./RecordBook";

/** The all-time record book of one series. Another series' results never appear in it. */
export async function RecordsView({ kind }: { kind: SeriesKind }) {
  const series = seriesWhere(kind);
  const u = await getUniverse();
  const [rows, tracks] = await Promise.all([
    db.recordEntry.findMany({ where: { series, trackId: null, layoutId: null, period: "ALL" }, orderBy: [{ recordKey: "asc" }, { rank: "asc" }, { subjectId: "asc" }] }),
    db.track.findMany({ where: visible.track(u), select: { id: true, name: true, slug: true }, orderBy: { name: "asc" } }),
  ]);
  const trackIdsWithRecords = new Set((await db.recordEntry.findMany({ where: { series, trackId: { not: null } }, distinct: ["trackId"], select: { trackId: true } })).map((r) => r.trackId));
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
      rows: rows
        .filter((r) => r.recordKey === d.key)
        .map((r) => {
          const holder = ref(r.subjectType, r.subjectId);
          const ctx = r.raceId && r.subjectType !== "RACE" ? ref("RACE", r.raceId) : r.seasonId && r.subjectType !== "SEASON" ? ref("SEASON", r.seasonId) : null;
          return { id: r.id, rank: r.rank, value: Number(r.value), display: r.display, holder, context: ctx, subjectType: r.subjectType };
        }),
    }))
    .filter((r) => r.rows.length > 0);

  return (
    <>
      <SectionHeading as="h1" kicker={kind === "premier" ? "All-time premier series" : "All-time Grand National series"}>Record Book</SectionHeading>
      <p className="-mt-1 mb-6 text-sm text-ink-2 max-w-prose">
        Every record is calculated by the archive from published official results. Ties share a rank. Records that depend on
        figures not always recorded — laps led, cautions, prize money — count only races where the figure is known.
        {kind === "premier"
          ? " Grand National results are kept in a record book of their own."
          : " Only Grand National races count here: what a driver did in the Cup series is in the premier series' record book."}
      </p>
      {records.length === 0 ? (
        <EmptyState title="No records can be calculated yet.">Records appear as official race results are published in the archive.</EmptyState>
      ) : (
        <RecordBook records={records} />
      )}
      {trackIdsWithRecords.size > 0 && (
        <section className="mt-10">
          <SectionHeading>Track Records</SectionHeading>
          <p className="text-sm mb-2 text-ink-2">Records at each track, by configuration and by decade, are kept on the track pages.</p>
          <ul className="columns-2 sm:columns-3 text-sm">
            {tracks.filter((t) => trackIdsWithRecords.has(t.id)).map((t) => (
              <li key={t.id}><Link className="link" href={`/tracks/${t.slug}${kind === "premier" ? "" : "?series=grand-national"}`}>{t.name}</Link></li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
