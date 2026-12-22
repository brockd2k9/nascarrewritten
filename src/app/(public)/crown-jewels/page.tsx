import Link from "next/link";
import { JewelBoards, JewelTabs } from "@/components/public/CrownJewelBoards";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Ref } from "@/components/ui/StatBits";
import { crownJewelEntries, crownJewelRaces, currentJewels, forSubject } from "@/lib/queries/crown-jewels";
import { RefCollector } from "@/lib/queries/stats";
import { jewelLines } from "@/stats/crown-jewels";

export const metadata = { title: "Crown Jewels" };

export default async function CrownJewelsPage() {
  const [races, jewels, entries] = await Promise.all([crownJewelRaces(), currentJewels(), crownJewelEntries()]);
  const refs = new RefCollector();
  for (const e of entries) refs.add("DRIVER", e.driverId).add("TEAM", e.teamId).add("MANUFACTURER", e.manufacturerId);
  const ref = await refs.resolve();
  const winners = new Map(entries.filter((e) => e.isWin).map((e) => [e.raceId, e]));
  const years = [...new Set(races.filter((r) => winners.has(r.id)).map((r) => r.year))].sort((a, b) => b - a);
  const lines = jewelLines(forSubject(entries, "driverId"));
  const sweep = jewels.length > 1 ? lines.filter((l) => l.different === jewels.length) : [];
  const yearOf = new Map(races.map((r) => [r.seasonId, r.year]));
  const multi = new Map<string, { driverId: string; year: number; wins: string[] }>();
  for (const r of races) {
    const w = winners.get(r.id);
    if (!w?.driverId) continue;
    const k = `${w.driverId}|${r.seasonId}`;
    const m = multi.get(k) ?? { driverId: w.driverId, year: yearOf.get(r.seasonId)!, wins: [] };
    m.wins.push(jewels.find((j) => j.key === r.jewel)!.name);
    multi.set(k, m);
  }
  const best = [...multi.values()].filter((m) => m.wins.length > 1).sort((a, b) => b.wins.length - a.wins.length || a.year - b.year);

  return (
    <>
      <SectionHeading as="h1" kicker="The biggest races of the year">Crown Jewels</SectionHeading>
      <JewelTabs jewels={jewels} current={null} />
      {entries.length === 0 ? (
        <EmptyState title="No crown jewel results are on file yet.">Statistics appear as official results of these races are published in the archive.</EmptyState>
      ) : (
        <div className="space-y-10">
          <JewelBoards entries={entries} jewels={jewels} refOf={ref} />
          <section>
            <SectionHeading>Feats</SectionHeading>
            <p className="text-sm">
              <strong>Won every crown jewel:</strong>{" "}
              {sweep.length ? sweep.map((l, i) => <span key={l.subjectId}>{i > 0 && ", "}<Ref r={ref("DRIVER", l.subjectId)} /></span>) : "no driver yet."}
            </p>
            {best.length > 0 && (
              <>
                <p className="mt-3 text-sm font-semibold">More than one in a season</p>
                <ul className="text-sm list-disc pl-5">
                  {best.map((m) => (
                    <li key={`${m.driverId}${m.year}`}><Ref r={ref("DRIVER", m.driverId)} />, <Link className="link" href={`/seasons/${m.year}`}>{m.year}</Link>: {m.wins.join(", ")}</li>
                  ))}
                </ul>
              </>
            )}
          </section>
          <section>
            <SectionHeading>Winners by Season</SectionHeading>
            <div className="overflow-x-auto">
              <table className="agate" aria-label="Crown jewel winners by season">
                <thead><tr><th>Year</th>{jewels.map((j) => <th key={j.key}>{j.name}</th>)}</tr></thead>
                <tbody>
                  {years.map((y) => (
                    <tr key={y}>
                      <td><Link className="link" href={`/seasons/${y}`}>{y}</Link></td>
                      {jewels.map((j) => {
                        const r = races.find((x) => x.year === y && x.jewel === j.key);
                        const w = r && winners.get(r.id);
                        return <td key={j.key}>{w ? <Link className="link" href={`/seasons/${y}/races/${r.slug}`}>{ref("DRIVER", w.driverId).name}</Link> : <span className="text-ink-3">—</span>}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
      <p className="mt-6 text-xs text-ink-3">Counted from published official results. The Talladega 500 is the second Talladega race of the season. Races keep their crown jewel place under sponsor names.</p>
    </>
  );
}
