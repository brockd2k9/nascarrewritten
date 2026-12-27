import Link from "next/link";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { EmptyState } from "@/components/ui/EmptyState";
import { displayName } from "@/lib/format";
import { getAllSeries } from "@/lib/queries/public";
import { comparableDrivers, compareRows, seasonFinishes } from "@/lib/queries/compare";
import { parseSeriesScope, seriesInScope, seriesLabel, type SeriesScope } from "@/lib/series";
import { slugify } from "@/lib/slug";
import { getUniverse } from "@/lib/universe";
import { bySeries, edge, groupBy, headToHead, inScope, type Known, type Scope, type Summary } from "@/stats/compare";

export const metadata = { title: "Compare Drivers" };

type Props = { searchParams: Promise<{ a?: string; b?: string; series?: string; season?: string; from?: string; to?: string }> };

const year = (v: string | undefined) => (v && /^\d{4}$/.test(v) ? Number(v) : null);
const fmt = (v: number | null, digits = 0) => (v == null ? null : digits ? v.toFixed(digits) : v.toLocaleString("en-US"));

/** A figure that may be unknown, with how many races it rests on. */
function KnownCell({ k, digits = 0 }: { k: Known; digits?: number }) {
  if (k.value == null) return <span className="text-ink-3" title="Not recorded for any race">—</span>;
  return (
    <>
      {fmt(k.value, digits)}
      {k.known < k.of && <span className="ml-1 text-[10px] text-ink-3" title="Not every race has this figure recorded">({k.known}/{k.of})</span>}
    </>
  );
}

type Metric = { label: string; a: number | null; b: number | null; cellA?: React.ReactNode; cellB?: React.ReactNode; lower?: boolean; bar?: boolean };

function MetricTable({ title, rows, nameA, nameB }: { title: string; rows: Metric[]; nameA: string; nameB: string }) {
  const max = Math.max(1, ...rows.filter((r) => r.bar).flatMap((r) => [r.a ?? 0, r.b ?? 0]));
  return (
    <table className="agate" aria-label={title}>
      <thead>
        <tr><th>{title}</th><th className="r">{nameA}</th><th className="r">{nameB}</th><th className="w-40" aria-label="Chart"></th></tr>
      </thead>
      <tbody>
        {rows.map((m) => {
          const e = edge(m.a, m.b, m.lower);
          return (
            <tr key={m.label}>
              <td>{m.label}{m.lower && <span className="text-[10px] text-ink-3"> (lower is better)</span>}</td>
              <td className={`r ${e === "A" ? "font-bold text-red" : ""}`}>{m.cellA ?? (m.a == null ? <span className="text-ink-3">—</span> : fmt(m.a, Number.isInteger(m.a) ? 0 : 2))}</td>
              <td className={`r ${e === "B" ? "font-bold text-navy" : ""}`}>{m.cellB ?? (m.b == null ? <span className="text-ink-3">—</span> : fmt(m.b, Number.isInteger(m.b) ? 0 : 2))}</td>
              <td>
                {m.bar && (
                  <div className="space-y-0.5" aria-hidden>
                    <div className="h-1.5 bg-red" style={{ width: `${((m.a ?? 0) / max) * 100}%` }} />
                    <div className="h-1.5 bg-navy" style={{ width: `${((m.b ?? 0) / max) * 100}%` }} />
                  </div>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function careerMetrics(a: Summary, b: Summary): Metric[] {
  return [
    { label: "Seasons with a start", a: a.seasons, b: b.seasons },
    { label: "Starts", a: a.starts, b: b.starts, bar: true },
    { label: "Wins", a: a.wins, b: b.wins, bar: true },
    { label: "Poles", a: a.poles, b: b.poles, bar: true },
    { label: "Top fives", a: a.top5, b: b.top5, bar: true },
    { label: "Top tens", a: a.top10, b: b.top10, bar: true },
    { label: "Laps led", a: a.lapsLed.value, b: b.lapsLed.value, cellA: <KnownCell k={a.lapsLed} />, cellB: <KnownCell k={b.lapsLed} /> },
    { label: "Races led", a: a.racesLed, b: b.racesLed },
    { label: "DNFs", a: a.dnf, b: b.dnf, lower: true },
    { label: "Disqualifications", a: a.dq, b: b.dq, lower: true },
    { label: "Did not qualify", a: a.dnq, b: b.dnq, lower: true },
  ];
}
function performanceMetrics(a: Summary, b: Summary): Metric[] {
  return [
    { label: "Win %", a: a.winPct, b: b.winPct },
    { label: "Top-five %", a: a.top5Pct, b: b.top5Pct },
    { label: "Top-ten %", a: a.top10Pct, b: b.top10Pct },
    { label: "DNF %", a: a.dnfPct, b: b.dnfPct, lower: true },
    { label: "Average start", a: a.avgStart.value, b: b.avgStart.value, lower: true, cellA: <KnownCell k={a.avgStart} digits={2} />, cellB: <KnownCell k={b.avgStart} digits={2} /> },
    { label: "Average finish", a: a.avgFinish.value, b: b.avgFinish.value, lower: true, cellA: <KnownCell k={a.avgFinish} digits={2} />, cellB: <KnownCell k={b.avgFinish} digits={2} /> },
  ];
}
function consistencyMetrics(a: Summary, b: Summary): Metric[] {
  return [
    { label: "Median finish", a: a.medianFinish.value, b: b.medianFinish.value, lower: true, cellA: <KnownCell k={a.medianFinish} digits={1} />, cellB: <KnownCell k={b.medianFinish} digits={1} /> },
    { label: "Finish spread (std. dev.)", a: a.finishStdDev.value, b: b.finishStdDev.value, lower: true, cellA: <KnownCell k={a.finishStdDev} digits={2} />, cellB: <KnownCell k={b.finishStdDev} digits={2} /> },
  ];
}
function championshipMetrics(a: Summary, b: Summary): Metric[] {
  return [
    { label: "Championships", a: a.championships, b: b.championships, bar: true },
    { label: "Best points finish", a: a.bestPointsFinish, b: b.bestPointsFinish, lower: true },
    { label: "Top-five points finishes", a: a.top5PointsFinishes, b: b.top5PointsFinishes },
  ];
}

export default async function CompareDriversPage({ searchParams }: Props) {
  const sp = await searchParams;
  const u = await getUniverse();
  const [all, drivers] = await Promise.all([getAllSeries(), comparableDrivers(u)]);
  const scope: SeriesScope = parseSeriesScope(sp.series);
  const series = seriesInScope(all, scope);
  const single = year(sp.season);
  const from = single ?? year(sp.from);
  const to = single ?? year(sp.to);
  const find = (v?: string) => (v ? (drivers.find((d) => d.slug === v) ?? drivers.find((d) => d.slug === slugify(v)) ?? null) : null);
  const A = find(sp.a);
  const B = find(sp.b);
  const range: Scope = { seriesIds: series.map((s) => s.id), from, to };
  const scopeText = [scope === "all" ? "All series, side by side" : `${seriesLabel(series[0] ?? { shortName: null, name: "Cup", isPremier: true })} Series`, single ? `${single} season` : from || to ? `${from ?? "first"}–${to ?? "latest"}` : "Career"].join(" · ");

  return (
    <>
      <SectionHeading as="h1" kicker="Head to head">Compare Drivers</SectionHeading>
      <form method="get" action="/compare/drivers" className="mb-6 flex flex-wrap items-end gap-3 border border-ink bg-paper-2/40 p-3" aria-label="Choose drivers">
        <datalist id="drivers">
          {drivers.map((d) => <option key={d.id} value={d.slug}>{displayName(d)}</option>)}
        </datalist>
        {(["a", "b"] as const).map((k, i) => (
          <label key={k} className="text-sm">
            <span className="display tracking-wider block text-xs text-ink-2">Driver {i ? "B" : "A"}</span>
            <input className="field-input w-56" name={k} list="drivers" defaultValue={(i ? B : A)?.slug ?? (i ? sp.b : sp.a) ?? ""} placeholder="Search drivers" autoComplete="off" />
          </label>
        ))}
        <label className="text-sm">
          <span className="display tracking-wider block text-xs text-ink-2">Series</span>
          <select className="field-input w-auto" name="series" defaultValue={scope}>
            <option value="cup">Cup Series</option>
            {all.some((s) => !s.isPremier) && <option value="gn">Grand National</option>}
            {all.some((s) => !s.isPremier) && <option value="all">All Series (side by side)</option>}
          </select>
        </label>
        <label className="text-sm">
          <span className="display tracking-wider block text-xs text-ink-2">Season</span>
          <input className="field-input w-20" name="season" inputMode="numeric" defaultValue={sp.season ?? ""} placeholder="any" />
        </label>
        <span className="text-xs text-ink-3 self-center">or</span>
        <label className="text-sm">
          <span className="display tracking-wider block text-xs text-ink-2">From</span>
          <input className="field-input w-20" name="from" inputMode="numeric" defaultValue={sp.from ?? ""} placeholder="first" />
        </label>
        <label className="text-sm">
          <span className="display tracking-wider block text-xs text-ink-2">To</span>
          <input className="field-input w-20" name="to" inputMode="numeric" defaultValue={sp.to ?? ""} placeholder="latest" />
        </label>
        <button className="btn btn-primary btn-sm" type="submit">Compare</button>
      </form>

      {!A || !B ? (
        <EmptyState title={sp.a || sp.b ? "Choose two drivers from the list." : "Choose two drivers to compare."}>
          Only drivers with published official results can be compared. Figures come from those results alone.
        </EmptyState>
      ) : (
        <Comparison A={A} B={B} range={range} series={series} scopeText={scopeText} u={u} />
      )}
      <p className="mt-8 text-xs text-ink-3 max-w-prose">
        See also <Link className="link" href="/compare/real-life">Rewritten vs. real life</Link>, which sets a driver&apos;s figures here beside verified real-world figures.
      </p>
    </>
  );
}

async function Comparison({ A, B, range, series, scopeText, u }: { A: { id: string; slug: string; firstName: string; lastName: string; suffix: string | null }; B: typeof A; range: Scope; series: Awaited<ReturnType<typeof getAllSeries>>; scopeText: string; u: Awaited<ReturnType<typeof getUniverse>> }) {
  const [ra, rb, sa, sb] = await Promise.all([compareRows(u, A.id, series), compareRows(u, B.id, series), seasonFinishes(u, A.id), seasonFinishes(u, B.id)]);
  const nameA = displayName(A);
  const nameB = displayName(B);
  const sumA = bySeries(ra, sa, range);
  const sumB = bySeries(rb, sb, range);
  const h2h = headToHead(ra, rb, range);
  const keep = inScope(range);
  const label = new Map(series.map((s) => [s.id, seriesLabel(s)]));
  const many = series.length > 1;
  const gaps = [...series].flatMap((s) => {
    const a = sumA.get(s.id)!;
    const b = sumB.get(s.id)!;
    return [
      a.avgFinish.known < a.starts && `${nameA}: finishing position recorded for ${a.avgFinish.known} of ${a.starts} ${label.get(s.id)} starts.`,
      b.avgFinish.known < b.starts && `${nameB}: finishing position recorded for ${b.avgFinish.known} of ${b.starts} ${label.get(s.id)} starts.`,
      a.lapsLed.known < a.starts && `${nameA}: laps led recorded for ${a.lapsLed.known} of ${a.starts} ${label.get(s.id)} starts.`,
      b.lapsLed.known < b.starts && `${nameB}: laps led recorded for ${b.lapsLed.known} of ${b.starts} ${label.get(s.id)} starts.`,
    ].filter((x): x is string => !!x);
  });
  const seasonsShown = [...new Set([...sa, ...sb].filter(keep).map((s) => `${s.year}|${s.seriesId}`))].sort();
  const trackA = groupBy(ra, range, (r) => ({ id: r.trackId, name: r.trackName }));
  const trackB = groupBy(rb, range, (r) => ({ id: r.trackId, name: r.trackName }));
  const sharedTracks = trackA.filter((t) => trackB.some((x) => x.id === t.id && x.seriesId === t.seriesId));
  const teams = (rows: typeof ra) => groupBy(rows, range, (r) => (r.teamId ? { id: r.teamId, name: r.teamName ?? "Unknown team" } : null));
  const makes = (rows: typeof ra) => groupBy(rows, range, (r) => (r.manufacturerId ? { id: r.manufacturerId, name: r.manufacturerName ?? "Unknown make" } : null));

  return (
    <div data-testid="comparison">
      <div className="mb-4 flex flex-wrap items-baseline gap-x-6 gap-y-1 border-y-4 border-ink py-2">
        <Link href={`/drivers/${A.slug}`} className="display text-3xl font-bold text-red hover:underline">{nameA}</Link>
        <span className="display text-xl text-ink-3">vs.</span>
        <Link href={`/drivers/${B.slug}`} className="display text-3xl font-bold text-navy hover:underline">{nameB}</Link>
        <span className="ml-auto display text-xs tracking-widest text-ink-2">{scopeText.toUpperCase()}</span>
      </div>
      {many && <p className="mb-3 text-sm text-ink-2">Each series is shown on its own. Figures from different series are never added together.</p>}
      {gaps.length > 0 && (
        <div className="mb-4 border-l-4 border-gold bg-paper-2/50 p-2 text-xs text-ink-2" data-testid="incomplete-data">
          <strong className="display tracking-wider">Incomplete records.</strong> Figures marked (x/y) rest on the races where they are recorded; unknown is never counted as zero.
          <ul className="mt-1 list-disc pl-5">{gaps.map((g) => <li key={g}>{g}</li>)}</ul>
        </div>
      )}

      {series.map((s) => {
        const a = sumA.get(s.id)!;
        const b = sumB.get(s.id)!;
        const h = h2h.bySeries.get(s.id)!;
        if (!a.entries && !b.entries) return <p key={s.id} className="mb-6 text-sm text-ink-3">Neither driver has a {label.get(s.id)} result in this period.</p>;
        return (
          <section key={s.id} className="mb-8" data-testid={`series-${s.slug}`}>
            {many && <h2 className="display text-2xl font-bold border-b-2 border-ink mb-3">{s.name}</h2>}
            <div className="grid gap-6 lg:grid-cols-2">
              <MetricTable title="Career" rows={careerMetrics(a, b)} nameA={nameA} nameB={nameB} />
              <div className="space-y-6">
                <MetricTable title="Performance" rows={performanceMetrics(a, b)} nameA={nameA} nameB={nameB} />
                <MetricTable title="Consistency" rows={consistencyMetrics(a, b)} nameA={nameA} nameB={nameB} />
                <MetricTable title="Championships" rows={championshipMetrics(a, b)} nameA={nameA} nameB={nameB} />
              </div>
            </div>
            <div className="mt-6">
              <SectionHeading>Head to Head</SectionHeading>
              <p className="mb-2 text-xs text-ink-3 max-w-prose">
                Method: only {label.get(s.id)} races both drivers started. In each, the driver with the better finishing position is ahead. Races where either finish is not
                recorded are listed but not decided. A shared race weekend is not a shared race.
              </p>
              <table className="agate max-w-xl" data-testid="h2h-summary">
                <tbody>
                  <tr><td>Races both started</td><td className="r font-semibold">{h.shared}</td></tr>
                  <tr><td>{nameA} finished ahead</td><td className={`r ${h.aAhead > h.bAhead ? "font-bold text-red" : ""}`}>{h.aAhead}</td></tr>
                  <tr><td>{nameB} finished ahead</td><td className={`r ${h.bAhead > h.aAhead ? "font-bold text-navy" : ""}`}>{h.bAhead}</td></tr>
                  <tr><td>Undecided (a finish not recorded)</td><td className="r">{h.unknown}</td></tr>
                  <tr><td>Wins in those races</td><td className="r">{h.aWins} – {h.bWins}</td></tr>
                </tbody>
              </table>
              {h.shared > 0 && (
                <details className="mt-2">
                  <summary className="link text-sm cursor-pointer">Inspect the {h.shared} races</summary>
                  <table className="agate mt-2">
                    <thead><tr><th>Date</th><th>Race</th><th>Track</th><th className="r">{nameA}</th><th className="r">{nameB}</th><th>Ahead</th></tr></thead>
                    <tbody>
                      {h2h.races.filter((r) => r.seriesId === s.id).map((r) => (
                        <tr key={r.raceId}>
                          <td className="whitespace-nowrap">{r.date ?? "—"}</td>
                          <td><Link className="link" href={r.raceHref}>{r.raceName}</Link></td>
                          <td>{r.trackName}</td>
                          <td className="r">{r.a ?? "—"}</td>
                          <td className="r">{r.b ?? "—"}</td>
                          <td>{r.ahead === "A" ? nameA : r.ahead === "B" ? nameB : <span className="text-ink-3">Not decided</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              )}
            </div>
          </section>
        );
      })}

      {seasonsShown.length > 0 && (
        <section className="mb-8">
          <SectionHeading>Season by Season</SectionHeading>
          <table className="agate">
            <thead><tr><th>Year</th>{many && <th>Series</th>}<th className="r">{nameA}: pos.</th><th className="r">Points</th><th className="r">{nameB}: pos.</th><th className="r">Points</th></tr></thead>
            <tbody>
              {seasonsShown.map((k) => {
                const [y, sid] = k.split("|");
                const x = sa.find((s) => String(s.year) === y && s.seriesId === sid);
                const z = sb.find((s) => String(s.year) === y && s.seriesId === sid);
                const e = edge(x?.finalPosition ?? null, z?.finalPosition ?? null, true);
                return (
                  <tr key={k}>
                    <td className="display font-bold">{y}</td>
                    {many && <td className="text-xs">{label.get(sid!)}</td>}
                    <td className={`r ${e === "A" ? "font-bold text-red" : ""}`}>{x?.finalPosition ?? "—"}{x?.champion ? " ★" : ""}{x && !x.complete ? <span className="text-[10px] text-ink-3"> (running)</span> : ""}</td>
                    <td className="r">{fmt(x?.points ?? null) ?? "—"}</td>
                    <td className={`r ${e === "B" ? "font-bold text-navy" : ""}`}>{z?.finalPosition ?? "—"}{z?.champion ? " ★" : ""}{z && !z.complete ? <span className="text-[10px] text-ink-3"> (running)</span> : ""}</td>
                    <td className="r">{fmt(z?.points ?? null) ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-ink-3">★ champion of a completed season. A season still in progress shows its running position.</p>
        </section>
      )}

      {sharedTracks.length > 0 && (
        <section className="mb-8">
          <SectionHeading>Tracks Both Raced</SectionHeading>
          <table className="agate">
            <thead><tr><th>Track</th>{many && <th>Series</th>}<th className="r">{nameA}: starts</th><th className="r">Wins</th><th className="r">Avg fin.</th><th className="r">{nameB}: starts</th><th className="r">Wins</th><th className="r">Avg fin.</th></tr></thead>
            <tbody>
              {sharedTracks.map((t) => {
                const o = trackB.find((x) => x.id === t.id && x.seriesId === t.seriesId)!;
                const e = edge(t.avgFinish.value, o.avgFinish.value, true);
                return (
                  <tr key={`${t.seriesId}|${t.id}`}>
                    <td>{t.name}</td>
                    {many && <td className="text-xs">{label.get(t.seriesId)}</td>}
                    <td className="r">{t.starts}</td><td className="r">{t.wins}</td><td className={`r ${e === "A" ? "font-bold text-red" : ""}`}><KnownCell k={t.avgFinish} digits={1} /></td>
                    <td className="r">{o.starts}</td><td className="r">{o.wins}</td><td className={`r ${e === "B" ? "font-bold text-navy" : ""}`}><KnownCell k={o.avgFinish} digits={1} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      <section className="mb-8 grid gap-6 md:grid-cols-2">
        {[{ who: nameA, rows: ra }, { who: nameB, rows: rb }].map(({ who, rows }) => (
          <div key={who}>
            <SectionHeading>{`${who}: Teams & Makes`}</SectionHeading>
            <table className="agate">
              <thead><tr><th>Team</th>{many && <th>Series</th>}<th className="r">Starts</th><th className="r">Wins</th></tr></thead>
              <tbody>{teams(rows).map((t) => <tr key={`${t.seriesId}|${t.id}`}><td>{t.name}</td>{many && <td className="text-xs">{label.get(t.seriesId)}</td>}<td className="r">{t.starts}</td><td className="r">{t.wins}</td></tr>)}</tbody>
            </table>
            <table className="agate mt-3">
              <thead><tr><th>Manufacturer</th>{many && <th>Series</th>}<th className="r">Starts</th><th className="r">Wins</th></tr></thead>
              <tbody>{makes(rows).map((t) => <tr key={`${t.seriesId}|${t.id}`}><td>{t.name}</td>{many && <td className="text-xs">{label.get(t.seriesId)}</td>}<td className="r">{t.starts}</td><td className="r">{t.wins}</td></tr>)}</tbody>
            </table>
          </div>
        ))}
      </section>
    </div>
  );
}
