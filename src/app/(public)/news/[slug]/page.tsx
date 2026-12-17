import Link from "next/link";
import { notFound } from "next/navigation";
import { EditorialDoc } from "@/components/public/EditorialDoc";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { formatPartialDate } from "@/lib/dates";
import { displayName, humanize } from "@/lib/format";
import { articleBySlug, relatedArticles } from "@/lib/queries/editorial";
import { getUniverse } from "@/lib/universe";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = await articleBySlug(await getUniverse(), slug);
  return { title: a ? a.title : "Article not found" };
}

export default async function ArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const u = await getUniverse();
  // Articles dated after the universe's present do not exist yet.
  const a = await articleBySlug(u, slug);
  if (!a) notFound();

  const links: { label: string; href: string; kind: string }[] = [];
  for (const r of a.relations) {
    if (r.person && r.person.isPublic && (!r.person.birthDate || r.person.birthDate <= u.currentDate)) links.push({ kind: "Driver", label: displayName(r.person), href: `/drivers/${r.person.slug}` });
    if (r.race && r.race.season.year <= u.currentYear) links.push({ kind: "Race", label: `${r.race.season.year} ${r.race.name}`, href: `/seasons/${r.race.season.year}/races/${r.race.slug}` });
    if (r.team && (!r.team.foundedYear || r.team.foundedYear <= u.currentYear)) links.push({ kind: "Team", label: r.team.name, href: `/teams/${r.team.slug}` });
    if (r.track && (!r.track.openedYear || r.track.openedYear <= u.currentYear)) links.push({ kind: "Track", label: r.track.name, href: `/tracks/${r.track.slug}` });
    if (r.manufacturer) links.push({ kind: "Manufacturer", label: r.manufacturer.name, href: `/manufacturers/${r.manufacturer.slug}` });
    if (r.season && r.season.year <= u.currentYear) links.push({ kind: "Season", label: `${r.season.year} season`, href: `/seasons/${r.season.year}` });
  }
  const related = await relatedArticles(
    u,
    a.id,
    a.date,
    a.relations.flatMap((r) =>
      (["personId", "raceId", "teamId", "trackId", "seasonId", "manufacturerId"] as const).filter((k) => r[k]).map((k) => ({ [k]: r[k] })),
    ),
  );

  return (
    <>
      <nav className="display text-sm tracking-wider mb-2 text-ink-3">
        <Link className="hover:text-red" href="/news">← News archive</Link>
        {a.category && <> · <Link className="hover:text-red" href={`/news?category=${a.category}`}>{humanize(a.category)}</Link></>}
      </nav>
      <div className="grid gap-8 lg:grid-cols-[1fr_17rem]">
        <div className="min-w-0 max-w-3xl">
          <header className="border-b-4 border-ink pb-3 mb-5">
            <div className="display text-sm tracking-[0.15em] text-red font-semibold uppercase">{formatPartialDate(a.date, "DAY")}</div>
            <h1 className="font-serif font-bold text-4xl md:text-5xl leading-[1.05] mt-1">{a.title}</h1>
            {a.subtitle && <p className="font-serif italic text-xl text-ink-2 mt-2">{a.subtitle}</p>}
            {a.byline && <p className="display text-xs tracking-[0.2em] text-ink-3 mt-3 uppercase">{a.byline}</p>}
          </header>
          <EditorialDoc doc={a} />
          {a.tags.length > 0 && (
            <p className="mt-6 text-xs display tracking-wider text-ink-3">
              Filed under:{" "}
              {a.tags.map((t, n) => (
                <span key={t}>{n > 0 && ", "}<Link className="link" href={`/news?tag=${encodeURIComponent(t)}`}>{t}</Link></span>
              ))}
            </p>
          )}
        </div>
        <aside className="space-y-6 text-sm">
          {links.length > 0 && (
            <section>
              <SectionHeading as="h3">In This Story</SectionHeading>
              <ul className="space-y-1">
                {links.map((l) => (
                  <li key={l.href}><span className="display text-xs text-ink-3 tracking-wider uppercase">{l.kind}</span> <Link className="link" href={l.href}>{l.label}</Link></li>
                ))}
              </ul>
            </section>
          )}
          {related.length > 0 && (
            <section>
              <SectionHeading as="h3">Related Stories</SectionHeading>
              <ul className="space-y-2">
                {related.map((r) => (
                  <li key={r.id}>
                    <div className="display text-xs text-ink-3 tracking-wider">{formatPartialDate(r.inUniverseDate, "DAY")}</div>
                    <Link className="link font-serif" href={`/news/${r.slug}`}>{r.title}</Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
