import Link from "next/link";
import { CATEGORY_LABEL, type TimelineItem } from "@/editorial/timeline";

/** A ruled, dated list of events, grouped by year — the yearbook's chronology column. */
export function TimelineList({ items, groupByYear = true }: { items: TimelineItem[]; groupByYear?: boolean }) {
  const years = groupByYear ? [...new Set(items.map((i) => i.year))] : [null];
  return (
    <div className="space-y-5">
      {years.map((y) => {
        const rows = y === null ? items : items.filter((i) => i.year === y);
        return (
          <section key={y ?? "all"} className={y !== null ? "grid grid-cols-[4.5rem_1fr] gap-3" : ""}>
            {y !== null && <div className="display font-extrabold text-2xl text-red leading-none pt-1">{y}</div>}
            <ol className="border-l-4 border-ink">
              {rows.map((e) => (
                <li key={e.key} className="pl-4 pb-3 relative">
                  <span
                    className={`absolute -left-[0.55rem] top-1.5 w-3 h-3 border-2 border-ink rounded-full ${e.importance === 1 ? "bg-red" : "bg-paper"}`}
                    aria-hidden
                  />
                  <div className="display text-xs text-ink-3 font-semibold tracking-wider uppercase">
                    {e.date ? e.when : y === null ? e.when : ""}
                    {(e.date || y === null) && " · "}
                    {CATEGORY_LABEL[e.category] ?? e.category}
                  </div>
                  <div className={e.importance === 1 ? "font-bold" : "font-semibold"}>
                    {e.href ? <Link className="link" href={e.href}>{e.title}</Link> : e.title}
                  </div>
                  {e.description && <p className="text-sm text-ink-2 font-serif">{e.description}</p>}
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
