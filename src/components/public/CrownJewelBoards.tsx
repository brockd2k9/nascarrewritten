import Link from "next/link";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Ref } from "@/components/ui/StatBits";
import type { EntityRef } from "@/lib/queries/stats";
import { forSubject, type CrownJewelEntry } from "@/lib/queries/crown-jewels";
import { jewelLines, type Jewel, type JewelLine } from "@/stats/crown-jewels";
import { JewelCells, JewelHead } from "./CrownJewelStatistics";

const LIMIT = 25;
type RefOf = (type: string, id: string | null | undefined) => EntityRef;

export function JewelTabs({ jewels, current }: { jewels: readonly Jewel[]; current: string | null }) {
  const tab = (href: string, label: string, on: boolean) => (
    <Link key={href} href={href} aria-current={on ? "page" : undefined} className={`display px-2 py-1 font-semibold tracking-wider border-b-4 ${on ? "border-red text-red" : "border-transparent hover:text-red"}`}>
      {label}
    </Link>
  );
  return (
    <nav aria-label="Crown jewel races" className="mb-6 flex flex-wrap gap-2">
      {tab("/crown-jewels", "All", current === null)}
      {jewels.map((j) => tab(`/crown-jewels/${j.slug}`, j.name, current === j.slug))}
    </nav>
  );
}

/** Leaderboards for drivers, teams and makes. With several jewels, wins are also split by race. */
export function JewelBoards({ entries, jewels, refOf }: { entries: CrownJewelEntry[]; jewels: readonly Jewel[]; refOf: RefOf }) {
  const split = jewels.length > 1;
  const board = (title: string, type: string, lines: JewelLine[]) => {
    const shown = lines.slice(0, LIMIT);
    return (
      <section key={title}>
        <SectionHeading>{title}</SectionHeading>
        <div className="overflow-x-auto">
          <table className="agate" aria-label={`Crown jewel statistics: ${title}`}>
            <thead>
              <tr>
                <th className="r">Pos</th>
                <th>{title.replace(/s$/, "")}</th>
                <JewelHead />
                {split && jewels.map((j) => <th key={j.key} className="r" title={`${j.name} wins`}>{j.short}</th>)}
                {split && <th className="r" title="How many different crown jewels were won">Diff.</th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((l) => (
                <tr key={l.subjectId}>
                  <td className="r">{lines.findIndex((x) => x.wins === l.wins) + 1}</td>
                  <td><Ref r={refOf(type, l.subjectId)} className="font-semibold" /></td>
                  <JewelCells l={l} />
                  {split && jewels.map((j) => <td key={j.key} className="r">{l.winsBy[j.key] ?? <span className="text-ink-3">0</span>}</td>)}
                  {split && <td className="r">{l.different} of {jewels.length}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {lines.length > LIMIT && <p className="mt-1 text-xs text-ink-3">The top {LIMIT} of {lines.length}. Everyone&apos;s record is on their own page.</p>}
      </section>
    );
  };
  return (
    <>
      {board("Drivers", "DRIVER", jewelLines(forSubject(entries, "driverId")))}
      {board("Teams", "TEAM", jewelLines(forSubject(entries, "teamId")))}
      {board("Manufacturers", "MANUFACTURER", jewelLines(forSubject(entries, "manufacturerId")))}
    </>
  );
}
