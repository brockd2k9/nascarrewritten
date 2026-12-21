import Link from "next/link";
import { formatPartialDate } from "@/lib/dates";
import type { Universe } from "@/lib/universe";

export function Masthead({ universe }: { universe: Universe }) {
  return (
    <header className="bg-chrome text-paper relative overflow-hidden">
      <div className="mast-stripes absolute top-0 bottom-0 right-[22%] w-24 opacity-90 hidden md:block" aria-hidden />
      <div className="relative mx-auto max-w-7xl px-4 pt-4 pb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <Link href="/" className="group block">
          <div className="display text-paper/60 text-xs font-semibold tracking-[0.25em]">The Stock Car Racing Archive</div>
          <div className="display font-extrabold text-4xl md:text-5xl leading-none">
            {universe.siteTitle.split(" ").map((w, i) => (
              <span key={i} className={i === 0 ? "text-paper" : "text-red group-hover:text-paper transition-colors"}>
                {i > 0 ? " " : ""}
                {w}
              </span>
            ))}
          </div>
        </Link>
        <div className="text-right display text-sm tracking-wider leading-tight">
          <div className="text-paper/90">{formatPartialDate(universe.currentDate, "DAY")}</div>
          <div className="text-paper/60">Records complete through the {universe.lastCompletedYear} season</div>
        </div>
      </div>
    </header>
  );
}
