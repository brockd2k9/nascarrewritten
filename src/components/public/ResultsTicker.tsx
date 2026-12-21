import Link from "next/link";
import { formatPartialDate } from "@/lib/dates";
import { loadShowcase } from "@/lib/queries/showcase";

/** The scoreboard strip above the masthead: every race of the latest season on file and its winner. */
export async function ResultsTicker() {
  const s = await loadShowcase();
  if (!s || s.races.length === 0) return null;
  return (
    <div className="bg-paper border-b border-rule">
      <div className="mx-auto max-w-7xl flex items-stretch">
        <Link
          href={`/seasons/${s.year}`}
          className="display shrink-0 flex flex-col justify-center px-4 bg-ink text-paper font-bold tracking-wider text-sm leading-tight hover:bg-red"
        >
          <span className="text-gold-2 text-xs">{s.year}</span>
          <span>Results</span>
        </Link>
        <ol className="flex overflow-x-auto ticker-scroll">
          {s.races.map((r) => (
            <li key={r.id} className="shrink-0 border-r border-rule">
              <Link href={r.href} className="block px-3 py-1.5 w-44 hover:bg-paper-2">
                <div className="display text-[0.7rem] tracking-wider text-ink-3 flex justify-between">
                  <span>{r.round ? `Rd ${r.round}` : "Non-points"}</span>
                  <span>{formatPartialDate(r.date, r.datePrecision as never, "short") ?? ""}</span>
                </div>
                <div className="text-xs font-semibold truncate">{r.track.name}</div>
                <div className="text-xs truncate text-ink-2">
                  {r.winner ? (
                    <>
                      <span className="display font-bold text-red mr-1">{r.winner.car ? `#${r.winner.car}` : "W"}</span>
                      {r.winner.name}
                    </>
                  ) : (
                    <span className="text-ink-3">Winner not on file</span>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
