import Link from "next/link";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Count, dec } from "@/components/ui/StatBits";
import { Val } from "@/components/ui/Val";
import { crownJewelEntries, currentJewels, forSubject } from "@/lib/queries/crown-jewels";
import { jewelLines, type JewelLine } from "@/stats/crown-jewels";

export const JewelHead = () => (
  <>
    <th className="r">Starts</th>
    <th className="r">Wins</th>
    <th className="r">Poles</th>
    <th className="r">Top 5</th>
    <th className="r">Top 10</th>
    <th className="r">Led</th>
    <th className="r" title="Best finish">Best</th>
    <th className="r" title="Average finish">Avg F</th>
  </>
);

export function JewelCells({ l }: { l: JewelLine }) {
  return (
    <>
      <td className="r">{l.starts}</td>
      <td className="r font-semibold">{l.wins}</td>
      <td className="r">{l.poles}</td>
      <td className="r">{l.top5}</td>
      <td className="r">{l.top10}</td>
      <td className="r"><Count v={l.lapsLed} known={l.lapsLedKnown} total={l.starts} /></td>
      <td className="r"><Val v={l.best} /></td>
      <td className="r"><Val v={dec(l.avgFinish, 1)} /></td>
    </>
  );
}

/** Crown jewel record of one driver, team or make, race by race. Nothing when it never entered one. */
export async function CrownJewelStatistics({ subject, id }: { subject: "driverId" | "teamId" | "manufacturerId"; id: string }) {
  const [jewels, entries] = await Promise.all([currentJewels(), crownJewelEntries({ [subject]: id })]);
  const all = forSubject(entries, subject);
  const total = jewelLines(all)[0];
  if (!total) return null;
  return (
    <section>
      <SectionHeading action={<Link className="link display text-sm tracking-wider" href="/crown-jewels">All crown jewels →</Link>}>Crown Jewel Races</SectionHeading>
      <div className="overflow-x-auto">
        <table className="agate" aria-label="Crown jewel statistics">
          <thead><tr><th>Race</th><JewelHead /></tr></thead>
          <tbody>
            {jewels.map((j) => {
              const l = jewelLines(all.filter((e) => e.jewel === j.key))[0];
              return l ? (
                <tr key={j.key}>
                  <td><Link className="link" href={`/crown-jewels/${j.slug}`}>{j.name}</Link></td>
                  <JewelCells l={l} />
                </tr>
              ) : null;
            })}
            <tr className="font-semibold"><td>Total</td><JewelCells l={total} /></tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
