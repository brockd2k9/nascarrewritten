import Link from "next/link";
import { formatPartialDate } from "@/lib/dates";
import { humanize } from "@/lib/format";

/** A compact list of dated headlines linking into the news archive. */
export function ArticleHeadlines({ articles }: { articles: { id: string; title: string; slug: string | null; inUniverseDate: Date | null; category: string | null; subtitle?: string | null }[] }) {
  return (
    <ul className="divide-y divide-rule border-y border-rule">
      {articles.map((a) => (
        <li key={a.id} className="py-2">
          <div className="display text-xs tracking-wider text-ink-3 uppercase">
            {formatPartialDate(a.inUniverseDate, "DAY")}
            {a.category && <> · {humanize(a.category)}</>}
          </div>
          <Link href={`/news/${a.slug}`} className="link font-semibold font-serif text-lg leading-snug">{a.title}</Link>
          {a.subtitle && <p className="text-sm text-ink-2">{a.subtitle}</p>}
        </li>
      ))}
    </ul>
  );
}
