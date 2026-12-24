import Link from "next/link";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Count, dec } from "@/components/ui/StatBits";
import { Val } from "@/components/ui/Val";
import { db } from "@/lib/db";
import { seasonPath, SERIES_REF, seriesWhere, type SeriesKind } from "@/lib/series";

/** One series' career and season-by-season statistics for a team or manufacturer, read from the engine's stat lines. */
export async function SubjectStatistics({ subjectType, subjectId, kind }: { subjectType: "TEAM" | "MANUFACTURER"; subjectId: string; kind: SeriesKind }) {
  const lines = await db.statLine.findMany({ where: { series: seriesWhere(kind), subjectType, subjectId, scope: { in: ["CAREER", "SEASON"] } } });
  const career = lines.find((l) => l.scope === "CAREER");
  if (!career || career.entries === 0) return null;
  const seasons = await db.season.findMany({ where: { id: { in: lines.filter((l) => l.seasonId).map((l) => l.seasonId!) } }, select: { id: true, year: true, series: SERIES_REF } });
  const yearOf = new Map(seasons.map((s) => [s.id, s.year]));
  const pathOf = new Map(seasons.map((s) => [s.id, seasonPath(s)]));
  const rows = lines.filter((l) => l.scope === "SEASON").sort((a, b) => (yearOf.get(a.seasonId!) ?? 0) - (yearOf.get(b.seasonId!) ?? 0));
  const all = [...rows.map((l) => ({ l, label: String(yearOf.get(l.seasonId!) ?? "?"), href: pathOf.get(l.seasonId!) ?? null })), { l: career, label: "Total", href: null }];
  return (
    <section>
      <SectionHeading>{kind === "premier" ? "Statistics" : "Grand National Statistics"}</SectionHeading>
      <div className="overflow-x-auto">
        <table className="agate">
          <thead>
            <tr>
              <th>Year</th>
              <th className="r">Entries</th>
              <th className="r">Starts</th>
              <th className="r">Wins</th>
              <th className="r">Poles</th>
              <th className="r">Top 5</th>
              <th className="r">Top 10</th>
              <th className="r">Led</th>
              <th className="r">Avg F</th>
              {subjectType === "TEAM" && <th className="r">Titles</th>}
            </tr>
          </thead>
          <tbody>
            {all.map(({ l, label, href }) => (
              <tr key={l.key} className={href ? "" : "font-semibold"}>
                <td>{href ? <Link className="link" href={href}>{label}</Link> : label}</td>
                <td className="r">{l.entries}</td>
                <td className="r">{l.starts}</td>
                <td className="r">{l.wins}</td>
                <td className="r">{l.poles}</td>
                <td className="r">{l.top5}</td>
                <td className="r">{l.top10}</td>
                <td className="r"><Count v={l.lapsLed} known={l.lapsLedKnown} total={l.starts} /></td>
                <td className="r"><Val v={dec(l.avgFinish, 1)} /></td>
                {subjectType === "TEAM" && <td className="r"><Val v={l.championships} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-ink-3">Calculated from published official results. Entries include cars that failed to qualify.{kind === "premier" ? "" : " Grand National races only; they do not count in the Cup statistics."}</p>
    </section>
  );
}
