import Link from "next/link";
import { seriesBase, statKeyPrefix } from "@/lib/series";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Change, pts, Ref } from "@/components/ui/StatBits";
import { db } from "@/lib/db";
import { seriesFor, seriesNameIn } from "@/lib/queries/public";
import { RefCollector, standingsAfter, standingsSubject } from "@/lib/queries/stats";
import { visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";

type Props = { seriesSlug?: string; params: Promise<{ year: string }>; searchParams: Promise<{ round?: string; owners?: string }> };

export async function standingsMetadata({ params, seriesSlug }: Props) {
  const { year } = await params;
  return { title: seriesSlug ? `${year} Grand National Point Standings` : `${year} Point Standings` };
}

export async function StandingsView({ params, searchParams, seriesSlug }: Props) {
  const { year: yearParam } = await params;
  const sp = await searchParams;
  const year = Number(yearParam);
  if (!Number.isInteger(year)) notFound();
  const u = await getUniverse();
  const series = await seriesFor(seriesSlug);
  if (!series) notFound();
  const seriesName = seriesNameIn(series, Number((await params).year));
  const season = await db.season.findFirst({ where: { ...visible.season(u, series.id), year }, select: { id: true, status: true } });
  if (!season) notFound();
  const championship = sp.owners === "1" ? "OWNER" : "DRIVER";
  const roundParam = sp.round ? Number(sp.round) : undefined;
  const st = await standingsAfter(season.id, championship, Number.isInteger(roundParam) ? roundParam : undefined);
  const races = await db.race.findMany({ where: { id: { in: st.rounds.map((r) => r.raceId) } }, select: { id: true, name: true, slug: true } });
  const raceName = new Map(races.map((r) => [r.id, r]));

  // Progression: position of every subject after every round (current subjects only).
  const all = st.rows.length
    ? await db.standingsRow.findMany({ where: { seasonId: season.id, championship, subjectKey: { in: st.rows.slice(0, 15).map((r) => r.subjectKey) } }, select: { subjectKey: true, round: true, position: true, tied: true } })
    : [];
  const prog = new Map<string, Map<number, string>>();
  for (const r of all) {
    if (!prog.has(r.subjectKey)) prog.set(r.subjectKey, new Map());
    prog.get(r.subjectKey)!.set(r.round, `${r.tied ? "T" : ""}${r.position}`);
  }

  const refs = new RefCollector();
  for (const r of st.rows) {
    const s = standingsSubject(r);
    refs.add(s.type, s.id);
    if (championship === "OWNER") refs.add("DRIVER", r.driverId);
  }
  const ref = await refs.resolve();
  const isLatest = st.round === st.rounds.at(-1)?.round;
  const final = isLatest && season.status === "COMPLETE" && st.rounds.at(-1)?.isFinal;
  const q = (o: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(o)) if (v !== undefined) p.set(k, String(v));
    const s = p.toString();
    return `${seriesBase(series)}/${year}/standings${s ? `?${s}` : ""}`;
  };
  const owners = championship === "OWNER" ? "1" : undefined;
  const thisRace = st.rounds.find((r) => r.round === st.round);

  return (
    <>
      <nav className="display text-sm tracking-wider mb-2 text-ink-3">
        <Link className="hover:text-red" href={`${seriesBase(series)}/${year}`}>← {year} Season</Link>
      </nav>
      <SectionHeading as="h1" kicker={`${year}${seriesName ? ` ${seriesName}` : ""} · ${championship === "DRIVER" ? "Drivers' championship" : "Owners' championship"}`}>
        {final ? "Final Point Standings" : "Point Standings"}
      </SectionHeading>

      <div className="flex flex-wrap gap-x-6 gap-y-2 mb-4 items-center text-sm">
        <div className="display tracking-wider flex gap-3">
          <Link className={championship === "DRIVER" ? "text-red font-semibold" : "link"} href={q({ round: sp.round })}>Drivers</Link>
          <Link className={championship === "OWNER" ? "text-red font-semibold" : "link"} href={q({ round: sp.round, owners: "1" })}>Owners</Link>
        </div>
        {st.rounds.length > 0 && (
          <form className="flex items-center gap-2" action={`${seriesBase(series)}/${year}/standings`}>
            {owners && <input type="hidden" name="owners" value="1" />}
            <label className="display tracking-wider text-ink-2" htmlFor="round">After round</label>
            <select id="round" name="round" defaultValue={st.round ?? undefined} className="field-input py-0.5! w-auto">
              {st.rounds.map((r) => (
                <option key={r.round} value={r.round}>
                  {r.round} — {raceName.get(r.raceId)?.name ?? "race"}
                </option>
              ))}
            </select>
            <button className="btn btn-sm btn-secondary" type="submit">Show</button>
          </form>
        )}
      </div>

      {st.rows.length === 0 ? (
        <EmptyState title="No standings can be calculated for this season yet.">
          Standings are calculated after every points race from published results and the season&apos;s points system.
        </EmptyState>
      ) : (
        <>
          {thisRace && raceName.get(thisRace.raceId) && (
            <p className="text-sm text-ink-2 mb-2">
              After round {st.round}, the{" "}
              <Link className="link" href={`${seriesBase(series)}/${year}/races/${raceName.get(thisRace.raceId)!.slug}`}>{raceName.get(thisRace.raceId)!.name}</Link>.
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="agate">
              <thead>
                <tr>
                  <th className="r">Pos</th>
                  <th className="c">±</th>
                  <th>{championship === "DRIVER" ? "Driver" : "Owner / car"}</th>
                  {championship === "OWNER" && <th>Last driver</th>}
                  <th className="r">Points</th>
                  <th className="r">Behind</th>
                  <th className="r">Starts</th>
                  <th className="r">Wins</th>
                  <th className="r">Poles</th>
                  <th className="r">Top 5</th>
                  <th className="r">Top 10</th>
                  <th className="r">DNF</th>
                  <th className="r">Led</th>
                </tr>
              </thead>
              <tbody>
                {st.rows.map((r) => {
                  const s = standingsSubject(r);
                  return (
                    <tr key={r.id}>
                      <td className="r font-semibold">{r.tied ? `T${r.position}` : r.position}</td>
                      <td className="c text-xs"><Change v={r.change} /></td>
                      <td>
                        <Ref r={ref(s.type, s.id)} />
                        {r.tiebreak && <div className="text-xs text-ink-3">{r.tiebreak}</div>}
                      </td>
                      {championship === "OWNER" && <td>{r.driverId ? <Ref r={ref("DRIVER", r.driverId)} /> : ""}</td>}
                      <td className="r font-semibold">
                        {pts(r.points)}
                        {r.unknownPointsRaces > 0 && <sup className="text-ink-3 cursor-help" title={`Points unknown for ${r.unknownPointsRaces} race(s); total is a minimum`}>†</sup>}
                      </td>
                      <td className="r">{Number(r.behind) === 0 ? "—" : `−${pts(r.behind)}`}</td>
                      <td className="r">{r.starts}</td>
                      <td className="r">{r.wins}</td>
                      <td className="r">{r.poles}</td>
                      <td className="r">{r.top5}</td>
                      <td className="r">{r.top10}</td>
                      <td className="r">{r.dnf}</td>
                      <td className="r">{r.lapsLed}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-ink-3">
            Calculated by the archive from official results, the season&apos;s points system and any documented penalties or adjustments.
            T = tied after all tiebreakers. † = points unknown for one or more races.
          </p>

          {st.rounds.length > 1 && (
            <section className="mt-8">
              <SectionHeading>Progression</SectionHeading>
              <div className="overflow-x-auto">
                <table className="agate">
                  <thead>
                    <tr>
                      <th>{championship === "DRIVER" ? "Driver" : "Owner / car"}</th>
                      {st.rounds.map((r) => (
                        <th key={r.round} className="c" title={raceName.get(r.raceId)?.name}>
                          <Link href={q({ round: r.round, owners })}>{r.round}</Link>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {st.rows.slice(0, 15).map((r) => {
                      const s = standingsSubject(r);
                      return (
                        <tr key={r.id}>
                          <td className="whitespace-nowrap"><Ref r={ref(s.type, s.id)} /></td>
                          {st.rounds.map((x) => (
                            <td key={x.round} className={`c ${x.round === st.round ? "font-semibold" : ""}`}>{prog.get(r.subjectKey)?.get(x.round) ?? ""}</td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-ink-3">Championship position after each round (top 15 shown).</p>
            </section>
          )}
        </>
      )}
    </>
  );
}
