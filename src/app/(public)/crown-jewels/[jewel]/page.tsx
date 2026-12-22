import Link from "next/link";
import { notFound } from "next/navigation";
import { JewelBoards, JewelTabs } from "@/components/public/CrownJewelBoards";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Ref } from "@/components/ui/StatBits";
import { Val } from "@/components/ui/Val";
import { crownJewelEntries, crownJewelRaces, currentJewels } from "@/lib/queries/crown-jewels";
import { RefCollector } from "@/lib/queries/stats";
import { CROWN_JEWELS } from "@/stats/crown-jewels";

type Props = { params: Promise<{ jewel: string }> };

export async function generateMetadata({ params }: Props) {
  const { jewel } = await params;
  return { title: CROWN_JEWELS.find((j) => j.slug === jewel)?.name ?? "Crown Jewels" };
}

export default async function CrownJewelPage({ params }: Props) {
  const { jewel: slug } = await params;
  const jewels = await currentJewels();
  const jewel = jewels.find((j) => j.slug === slug);
  if (!jewel) notFound();
  const [all, entries] = await Promise.all([crownJewelRaces(), crownJewelEntries({ jewel: jewel.key })]);
  const refs = new RefCollector();
  for (const e of entries) refs.add("DRIVER", e.driverId).add("TEAM", e.teamId).add("MANUFACTURER", e.manufacturerId);
  const ref = await refs.resolve();
  const winners = new Map(entries.filter((e) => e.isWin).map((e) => [e.raceId, e]));
  const poles = new Map(entries.filter((e) => e.isPole).map((e) => [e.raceId, e]));
  const run = all.filter((r) => r.jewel === jewel.key && winners.has(r.id)).reverse();
  return (
    <>
      <SectionHeading as="h1" kicker="Crown Jewel">{jewel.name}</SectionHeading>
      <JewelTabs jewels={jewels} current={jewel.slug} />
      {run.length === 0 ? (
        <EmptyState title={`No ${jewel.name} results are on file yet.`} />
      ) : (
        <div className="space-y-10">
          <section>
            <SectionHeading>Winners</SectionHeading>
            <div className="overflow-x-auto">
              <table className="agate" aria-label={`${jewel.name} winners`}>
                <thead><tr><th>Year</th><th>Race</th><th>Winner</th><th>Team</th><th>Make</th><th className="r" title="Laps led by the winner">Led</th><th>Pole</th></tr></thead>
                <tbody>
                  {run.map((r) => {
                    const w = winners.get(r.id)!;
                    const p = poles.get(r.id);
                    return (
                      <tr key={r.id}>
                        <td>{r.year}</td>
                        <td><Link className="link" href={`/seasons/${r.year}/races/${r.slug}`}>{r.name}</Link></td>
                        <td>{w.driverId ? <Ref r={ref("DRIVER", w.driverId)} className="font-semibold" /> : <Val v={null} />}</td>
                        <td>{w.teamId ? <Ref r={ref("TEAM", w.teamId)} /> : <Val v={null} />}</td>
                        <td>{w.manufacturerId ? <Ref r={ref("MANUFACTURER", w.manufacturerId)} /> : <Val v={null} />}</td>
                        <td className="r"><Val v={w.lapsLed} /></td>
                        <td>{p?.driverId ? <Ref r={ref("DRIVER", p.driverId)} /> : <Val v={null} />}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
          <JewelBoards entries={entries} jewels={[jewel]} refOf={ref} />
        </div>
      )}
      <p className="mt-6 text-xs text-ink-3">Counted from published official results.{jewel.key === "TALLADEGA_500" && " The second Talladega race of the season, under any name."}</p>
    </>
  );
}
