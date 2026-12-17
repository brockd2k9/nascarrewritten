import Link from "next/link";
import { PhotoFigure } from "@/components/public/EditorialDoc";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { humanize } from "@/lib/format";
import { ARTICLE_CATEGORIES, articleYears, listArticles } from "@/lib/queries/editorial";
import { visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";

export const metadata = { title: "News Archive" };

type SP = { category?: string; year?: string; decade?: string; q?: string; driver?: string; team?: string; track?: string; tag?: string; page?: string };

function teaser(md: string, n = 240) {
  const plain = md.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[#*_>`]/g, "").replace(/\s+/g, " ").trim();
  return plain.length > n ? `${plain.slice(0, n).replace(/\s+\S*$/, "")}…` : plain;
}

export default async function NewsArchive({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const u = await getUniverse();
  const num = (v?: string) => (v && /^\d{4}$/.test(v) ? Number(v) : null);
  const [person, team, track] = await Promise.all([
    sp.driver ? db.person.findFirst({ where: { slug: sp.driver, ...visible.person(u) }, select: { id: true, firstName: true, lastName: true, suffix: true } }) : null,
    sp.team ? db.team.findFirst({ where: { slug: sp.team, ...visible.team(u) }, select: { id: true, name: true } }) : null,
    sp.track ? db.track.findFirst({ where: { slug: sp.track, ...visible.track(u) }, select: { id: true, name: true } }) : null,
  ]);
  const page = Math.max(1, Number(sp.page) || 1);
  const result = await listArticles(u, {
    category: sp.category,
    year: num(sp.year),
    decade: num(sp.decade),
    q: sp.q,
    tag: sp.tag,
    personId: person?.id,
    teamId: team?.id,
    trackId: track?.id,
    page,
  });
  const years = await articleYears(u);
  const decades = [...new Set(years.map(([y]) => Math.floor(y / 10) * 10))];
  const link = (patch: Partial<SP>) => {
    const next = { ...sp, page: undefined, ...patch };
    const qs = new URLSearchParams(Object.entries(next).filter(([, v]) => v) as [string, string][]).toString();
    return `/news${qs ? `?${qs}` : ""}`;
  };
  const filters = [
    sp.category && `${humanize(sp.category)}`,
    sp.year && sp.year,
    !sp.year && sp.decade && `${sp.decade}s`,
    person && `${person.firstName} ${person.lastName}`,
    team?.name,
    track?.name,
    sp.tag && `“${sp.tag}”`,
    sp.q && `search: ${sp.q}`,
  ].filter(Boolean);
  const [lead, ...rest] = result.articles;

  return (
    <>
      <SectionHeading as="h1" kicker="From the archive">News</SectionHeading>
      <p className="-mt-1 mb-6 font-serif text-ink-2 max-w-3xl">
        Race reports, driver and team news, rule changes and features as they were written at the time, from 1948 through {formatPartialDate(u.currentDate, "DAY")}.
      </p>

      <div className="grid gap-8 lg:grid-cols-[1fr_16rem]">
        <div className="min-w-0">
          {filters.length > 0 && (
            <p className="text-sm mb-4">
              Showing {result.total} article{result.total === 1 ? "" : "s"}: {filters.join(" · ")} — <Link className="link" href="/news">clear</Link>
            </p>
          )}
          {result.articles.length === 0 ? (
            <EmptyState title={filters.length ? "No articles match." : "No articles have been published yet."}>
              {filters.length ? "Try a wider date range or another category." : "The archive's news pages fill as the editorial staff publishes them."}
            </EmptyState>
          ) : (
            <>
              {lead && page === 1 && (
                <article className="border-b-4 border-ink pb-5 mb-5 grid gap-4 md:grid-cols-[1fr_16rem]">
                  <div>
                    <div className="display text-xs tracking-[0.15em] text-red font-semibold uppercase">
                      {formatPartialDate(lead.date, "DAY")}{lead.category && ` · ${humanize(lead.category)}`}
                    </div>
                    <h2 className="font-serif font-bold text-3xl leading-tight mt-1">
                      <Link href={`/news/${lead.slug}`} className="hover:text-red">{lead.title}</Link>
                    </h2>
                    {lead.subtitle && <p className="font-serif italic text-lg text-ink-2 mt-1">{lead.subtitle}</p>}
                    <p className="font-serif mt-2">{teaser(lead.body, 360)}</p>
                    {lead.byline && <p className="display text-xs tracking-wider text-ink-3 mt-2">{lead.byline}</p>}
                  </div>
                  {lead.lead && <PhotoFigure p={lead.lead} />}
                </article>
              )}
              <ul className="divide-y divide-rule">
                {(page === 1 ? rest : result.articles).map((a) => (
                  <li key={a.id} className="py-3 grid gap-3 grid-cols-[1fr_auto]">
                    <div>
                      <div className="display text-xs tracking-[0.15em] text-ink-3 uppercase">
                        {formatPartialDate(a.date, "DAY")}
                        {a.category && <> · <Link className="hover:text-red" href={link({ category: a.category })}>{humanize(a.category)}</Link></>}
                      </div>
                      <h3 className="font-serif font-bold text-xl leading-snug">
                        <Link href={`/news/${a.slug}`} className="hover:text-red">{a.title}</Link>
                      </h3>
                      {a.subtitle && <p className="font-serif italic text-ink-2">{a.subtitle}</p>}
                      <p className="text-sm text-ink-2 font-serif mt-1">{teaser(a.body)}</p>
                    </div>
                    {a.lead && <img src={a.lead.url} alt="" className="w-28 h-20 object-cover border border-rule hidden sm:block" loading="lazy" />}
                  </li>
                ))}
              </ul>
              {result.pages > 1 && (
                <nav className="display text-sm tracking-wider flex justify-between mt-4 border-t-2 border-ink pt-2">
                  <span>{page > 1 && <Link className="link" href={link({ page: String(page - 1) })}>← Newer</Link>}</span>
                  <span className="text-ink-3">Page {page} of {result.pages}</span>
                  <span>{page < result.pages && <Link className="link" href={link({ page: String(page + 1) })}>Older →</Link>}</span>
                </nav>
              )}
            </>
          )}
        </div>

        <aside className="space-y-5 text-sm">
          <form action="/news" className="space-y-1">
            <label className="display text-xs tracking-wider font-semibold" htmlFor="news-q">Search the archive</label>
            <div className="flex gap-1">
              <input id="news-q" name="q" defaultValue={sp.q} className="field-input" placeholder="Name, race, subject" />
              <button className="btn btn-sm">Go</button>
            </div>
            {sp.category && <input type="hidden" name="category" value={sp.category} />}
          </form>
          <div>
            <div className="display text-xs tracking-wider font-semibold border-b border-ink mb-1">Section</div>
            <ul>
              <li><Link className={!sp.category ? "text-red font-semibold" : "link"} href={link({ category: undefined })}>All sections</Link></li>
              {ARTICLE_CATEGORIES.map((c) => (
                <li key={c}><Link className={sp.category === c ? "text-red font-semibold" : "link"} href={link({ category: c })}>{humanize(c)}</Link></li>
              ))}
            </ul>
          </div>
          {decades.length > 0 && (
            <div>
              <div className="display text-xs tracking-wider font-semibold border-b border-ink mb-1">By date</div>
              <ul className="space-y-1">
                <li><Link className={!sp.decade && !sp.year ? "text-red font-semibold" : "link"} href={link({ decade: undefined, year: undefined })}>All years</Link></li>
                {decades.map((d) => (
                  <li key={d}>
                    <Link className={sp.decade === String(d) && !sp.year ? "text-red font-semibold" : "link"} href={link({ decade: String(d), year: undefined })}>{d}s</Link>
                    {sp.decade === String(d) && (
                      <span className="flex flex-wrap gap-x-2 ml-2 text-xs">
                        {years.filter(([y]) => y >= d && y < d + 10).map(([y, n]) => (
                          <Link key={y} className={sp.year === String(y) ? "text-red font-semibold" : "link"} href={link({ year: String(y) })}>{y} ({n})</Link>
                        ))}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
