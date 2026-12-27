import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { comparableDrivers } from "@/lib/queries/compare";
import { getAllSeries } from "@/lib/queries/public";
import { parseSeriesScope, seriesInScope, seriesLabel } from "@/lib/series";
import { slugify } from "@/lib/slug";
import { getUniverse } from "@/lib/universe";
import { diff, FIELD_LABEL, HISTORICAL_FIELDS, LOWER_IS_BETTER, PUBLISHABLE, type Confidence, type HistoricalField } from "@/historical/parse";

export const metadata = { title: "Rewritten vs. Real Life" };

type Props = { searchParams: Promise<{ driver?: string; series?: string }> };
type Person = { id: string; slug: string; firstName: string; lastName: string; suffix: string | null };
const PERSON = { id: true, slug: true, firstName: true, lastName: true, suffix: true } as const;

/**
 * A driver's figures in this archive beside real-world reference figures.
 * Real figures come only from approved, verified (or single-source) reference
 * lines, never from result tables. Neither side is treated as correct.
 */
export default async function RealLifePage({ searchParams }: Props) {
  const sp = await searchParams;
  const u = await getUniverse();
  const all = await getAllSeries();
  const scope = parseSeriesScope(sp.series);
  const series = seriesInScope(all, scope);
  const withRefs = await db.historicalStatLine.findMany({ where: { status: "APPROVED", personId: { not: null }, confidence: { in: [...PUBLISHABLE] } }, distinct: ["personId"], select: { personId: true } });
  // Every driver with a counted archive race can be chosen, plus any with real figures on file;
  // the real side says so when a driver has none yet.
  const withReal = new Set(withRefs.map((r) => r.personId!));
  const [raced, referenced] = await Promise.all([
    comparableDrivers(u),
    db.person.findMany({ where: { id: { in: [...withReal] }, isPublic: true }, select: PERSON }),
  ]);
  const byId = new Map<string, Person>([...raced, ...referenced].map((p) => [p.id, { id: p.id, slug: p.slug, firstName: p.firstName, lastName: p.lastName, suffix: p.suffix }]));
  const people = [...byId.values()].sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
  const driver = sp.driver
    ? (people.find((p) => p.slug === sp.driver || p.slug === slugify(sp.driver!)) ?? (await db.person.findFirst({ where: { slug: sp.driver, isPublic: true }, select: PERSON })))
    : null;

  return (
    <>
      <SectionHeading as="h1" kicker="Reference">Rewritten vs. Real Life</SectionHeading>
      <p className="-mt-1 mb-4 max-w-prose text-sm text-ink-2">
        The archive&apos;s figures for a driver beside real-world figures from cited sources. The real figures are a reference: they are kept apart from the archive and never
        change it. The difference column shows how far the two lines of history have drifted apart. It does not say which is right.
      </p>
      <form method="get" action="/compare/real-life" className="mb-6 flex flex-wrap items-end gap-3 border border-ink bg-paper-2/40 p-3">
        <datalist id="real-drivers">{people.map((p) => <option key={p.id} value={p.slug}>{`${displayName(p)}${withReal.has(p.id) ? " · real figures on file" : ""}`}</option>)}</datalist>
        <label className="text-sm">
          <span className="display tracking-wider block text-xs text-ink-2">Driver</span>
          <input className="field-input w-56" name="driver" list="real-drivers" defaultValue={driver?.slug ?? sp.driver ?? ""} placeholder="Search drivers" autoComplete="off" />
        </label>
        <label className="text-sm">
          <span className="display tracking-wider block text-xs text-ink-2">Series</span>
          <select className="field-input w-auto" name="series" defaultValue={scope}>
            <option value="cup">Cup Series</option>
            {all.some((s) => !s.isPremier) && <option value="gn">Grand National</option>}
            {all.some((s) => !s.isPremier) && <option value="all">All Series (side by side)</option>}
          </select>
        </label>
        <button className="btn btn-sm" type="submit">Compare</button>
        <span className="ml-auto text-xs text-ink-3">
          {people.length.toLocaleString("en-US")} drivers to choose from · {withReal.size.toLocaleString("en-US")} with verified real-life figures on file
        </span>
      </form>
      {withReal.size === 0 && (
        <p className="mb-4 border-l-4 border-red bg-paper-2/40 px-3 py-2 text-sm" data-testid="no-real-figures">
          No real-life figures have been approved yet, so every driver&apos;s real-life column reads &ldquo;Historical data unavailable&rdquo;. Real figures are imported in
          Admin &rarr; Real-Life Reference Data, from a cited source, and appear here once approved.
        </p>
      )}
      {!driver ? (
        <EmptyState title={sp.driver ? "No driver by that name." : "Choose a driver."}>Real-life figures appear only once they are sourced, verified and approved.</EmptyState>
      ) : (
        <DriverReal person={driver} series={series} currentYear={u.currentYear} />
      )}
    </>
  );
}

async function DriverReal({ person, series, currentYear }: { person: Person; series: Awaited<ReturnType<typeof getAllSeries>>; currentYear: number }) {
  const ids = series.map((s) => s.id);
  const [real, lines] = await Promise.all([
    db.historicalStatLine.findMany({ where: { personId: person.id, seriesId: { in: ids }, status: "APPROVED" }, orderBy: [{ year: "asc" }] }),
    db.statLine.findMany({ where: { subjectType: "DRIVER", subjectId: person.id, seriesId: { in: ids }, scope: { in: ["CAREER", "SEASON"] }, trackId: null } }),
  ]);
  const seasons = new Map((await db.season.findMany({ where: { id: { in: lines.map((l) => l.seasonId!).filter(Boolean) } }, select: { id: true, year: true, status: true } })).map((s) => [s.id, s]));
  const rewritten = (seriesId: string, year: number | null): Record<HistoricalField, number | null> | null => {
    const l = lines.find((x) => x.seriesId === seriesId && (year == null ? x.scope === "CAREER" : x.scope === "SEASON" && seasons.get(x.seasonId!)?.year === year));
    if (!l || (year != null && year > currentYear)) return null;
    // A season's final position and points count only once the season is complete.
    const complete = year == null || seasons.get(l.seasonId!)?.status === "COMPLETE";
    return {
      starts: l.starts, wins: l.wins, poles: l.poles, top5: l.top5, top10: l.top10,
      lapsLed: l.lapsLedKnown > 0 ? l.lapsLed : null, dnf: l.dnf, championships: l.championships ?? null,
      finalPosition: complete && year != null ? l.finalPosition : null, points: complete && year != null && l.points != null ? Number(l.points) : null,
    };
  };
  const many = series.length > 1;
  return (
    <div data-testid="real-life">
      <div className="mb-4 border-y-4 border-ink py-2">
        <Link href={`/drivers/${person.slug}`} className="display text-3xl font-bold hover:text-red">{displayName(person)}</Link>
      </div>
      {series.map((s) => {
        const years = [...new Set([
          ...real.filter((r) => r.seriesId === s.id && r.year != null).map((r) => r.year!),
          ...lines.filter((l) => l.seriesId === s.id && l.scope === "SEASON").map((l) => seasons.get(l.seasonId!)?.year).filter((y): y is number => y != null && y <= currentYear),
        ])].sort((a, b) => a - b);
        const blocks = [null, ...years].map((y) => ({ y, ref: real.find((r) => r.seriesId === s.id && r.year === y) ?? null, rw: rewritten(s.id, y) })).filter((b) => b.ref || b.rw);
        return (
          <section key={s.id} className="mb-10">
            {many && <h2 className="display text-2xl font-bold border-b-2 border-ink mb-3">{s.name}</h2>}
            {blocks.length === 0 && <p className="text-sm text-ink-3">No {seriesLabel(s)} figures on either side.</p>}
            {blocks.map(({ y, ref, rw }) => {
              const publishable = !!ref && PUBLISHABLE.has(ref.confidence as Confidence);
              return (
                <div key={y ?? "career"} className="mb-6" data-testid={`real-${s.slug}-${y ?? "career"}`}>
                  <h3 className="display text-lg font-bold tracking-wider">{y == null ? `Career · ${seriesLabel(s)}` : `${y} · ${seriesLabel(s)}`}</h3>
                  <table className="agate max-w-3xl">
                    <thead><tr><th>Statistic</th><th className="r">Rewritten</th><th className="r">Real life</th><th className="r">Difference</th><th>Higher</th></tr></thead>
                    <tbody>
                      {HISTORICAL_FIELDS.map((f) => {
                        const a = rw?.[f] ?? null;
                        const b = publishable && ref!.completeFields.includes(f) ? ((ref as unknown as Record<string, number | null>)[f] ?? null) : null;
                        const d = diff(a, b);
                        const note = d.higher && d.higher !== "EVEN" && LOWER_IS_BETTER.has(f) ? " (lower is better)" : "";
                        return (
                          <tr key={f}>
                            <td>{FIELD_LABEL[f]}</td>
                            <td className="r">{a ?? <span className="text-ink-3 text-xs">{rw ? "Not recorded" : "No archive figure"}</span>}</td>
                            <td className="r">{b ?? <span className="text-ink-3 text-xs">{ref && !publishable ? "Not verified" : "Historical data unavailable"}</span>}</td>
                            <td className="r">{d.delta == null ? "" : d.delta > 0 ? `+${d.delta}` : d.delta}</td>
                            <td className="text-xs">{d.higher === "REWRITTEN" ? `Rewritten${note}` : d.higher === "REAL" ? `Real life${note}` : d.higher === "EVEN" ? "Even" : ""}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <p className="mt-1 text-xs text-ink-3">
                    {!ref ? (
                      "No real-life figures on file for this line."
                    ) : publishable ? (
                      <>
                        Source: {ref.sourceUrl ? <a className="link" href={ref.sourceUrl} rel="noreferrer" target="_blank">{ref.sourceTitle}</a> : ref.sourceTitle} · confidence{" "}
                        {ref.confidence.toLowerCase().replace("_", " ")}
                        {ref.lastVerifiedAt ? ` · last verified ${ref.lastVerifiedAt.toISOString().slice(0, 10)}` : " · last verified: not recorded"}
                        {` · real series: ${ref.seriesLabel}`}
                      </>
                    ) : (
                      "A real-life figure is on file but not verified, so it is not shown."
                    )}
                    {y != null && " Points systems differ between the archive and real life, so the points rows are not like for like."}
                  </p>
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
