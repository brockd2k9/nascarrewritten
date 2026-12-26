import Link from "next/link";

export interface SeriesTab {
  value: string;
  label: string;
}

/**
 * A row of series choices (Cup / Grand National / All Series) that keeps the
 * page's other query parameters. Plain links: works without JavaScript.
 */
export function SeriesTabs({ tabs, current, href, label = "Series" }: { tabs: SeriesTab[]; current: string; href: (value: string) => string; label?: string }) {
  return (
    <nav aria-label={label} className="mb-4 flex flex-wrap items-center gap-0 border-b-2 border-ink" data-testid="series-tabs">
      <span className="display text-xs tracking-widest text-ink-3 mr-3">{label.toUpperCase()}</span>
      {tabs.map((t) => {
        const active = t.value === current;
        return (
          <Link
            key={t.value}
            href={href(t.value)}
            aria-current={active ? "page" : undefined}
            className={`display text-sm font-semibold tracking-wider px-3 py-1.5 -mb-[2px] border-b-4 ${active ? "border-red text-ink" : "border-transparent text-ink-3 hover:text-red"}`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
