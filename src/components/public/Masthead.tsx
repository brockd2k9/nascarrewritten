import Link from "next/link";
import { formatPartialDate } from "@/lib/dates";
import type { Universe } from "@/lib/universe";

export function Masthead({ universe }: { universe: Universe }) {
  return (
    <header className="bg-ink text-paper">
      <div className="mx-auto max-w-6xl px-4 pt-4 pb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <Link href="/" className="group block">
          <div className="display text-gold-2 text-xs font-semibold tracking-[0.3em]">The Stock Car Racing Archive</div>
          <div className="display italic font-extrabold text-4xl md:text-5xl leading-none">
            {universe.siteTitle.split(" ").map((w, i) => (
              <span key={i} className={i === 0 ? "text-paper" : "text-red group-hover:text-gold-2 transition-colors"}>
                {i > 0 ? " " : ""}
                {w}
              </span>
            ))}
          </div>
        </Link>
        <div className="text-right display text-sm tracking-wider leading-tight">
          <div className="text-paper/90">{formatPartialDate(universe.currentDate, "DAY")}</div>
          <div className="text-gold-2">Records complete through the {universe.lastCompletedYear} season</div>
        </div>
      </div>
      <div className="h-1 bg-gold" />
    </header>
  );
}
