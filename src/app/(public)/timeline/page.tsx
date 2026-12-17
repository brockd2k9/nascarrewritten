import Link from "next/link";
import { TimelineList } from "@/components/public/TimelineList";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { CATEGORY_LABEL, loadTimeline } from "@/editorial/timeline";
import { db } from "@/lib/db";
import { displayName, sortName } from "@/lib/format";
import { visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";

export const metadata = { title: "Historical Timeline" };

type SP = { from?: string; to?: string; decade?: string; driver?: string; team?: string; track?: string; make?: string; category?: string; detail?: string };

const LEVELS = [
  { v: "1", label: "Landmarks only" },
  { v: "2", label: "Notable events" },
  { v: "3", label: "Everything" },
];

export default async function TimelinePage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const u = await getUniverse();
  const yr = (v?: string) => (v && /^\d{4}$/.test(v) ? Number(v) : null);
  const decade = yr(sp.decade);
  let yearFrom = decade ?? yr(sp.from);
  let yearTo = decade !== null ? decade + 9 : yr(sp.to);
  if (yearFrom && yearTo && yearFrom > yearTo) [yearFrom, yearTo] = [yearTo, yearFrom];

  const [drivers, teams, tracks, makes] = await Promise.all([
    db.person.findMany({
      where: { ...visible.person(u), entriesAsDriver: { some: { race: visible.race(u) } } },
      select: { id: true, slug: true, firstName: true, lastName: true, suffix: true, nickname: true },
    }),
    db.team.findMany({ where: visible.team(u), select: { id: true, slug: true, name: true }, orderBy: { name: "asc" } }),
    db.track.findMany({ where: visible.track(u), select: { id: true, slug: true, name: true }, orderBy: { name: "asc" } }),
    db.manufacturer.findMany({ select: { id: true, slug: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  drivers.sort((a, b) => sortName(a).localeCompare(sortName(b)));
  const person = drivers.find((d) => d.slug === sp.driver);
  const team = teams.find((t) => t.slug === sp.team);
  const track = tracks.find((t) => t.slug === sp.track);
  const make = makes.find((m) => m.slug === sp.make);
  const category = sp.category && CATEGORY_LABEL[sp.category] ? sp.category : null;
  const followed = !!(person || team || track || make);
  const detail = ["1", "2", "3"].includes(sp.detail ?? "") ? Number(sp.detail) : followed ? 3 : 1;

  // Unfiltered, the full chronology is long, so it opens on landmarks only.
  const items = await loadTimeline(u, {
    yearFrom,
    yearTo,
    personId: person?.id,
    teamId: team?.id,
    trackId: track?.id,
    manufacturerId: make?.id,
    category,
    detail,
  });

  const firstYear = 1948;
  const decades: number[] = [];
  for (let d = Math.floor(firstYear / 10) * 10; d <= u.currentYear; d += 10) decades.push(d);
  const link = (patch: Partial<SP>) => {
    const next = { ...sp, ...patch };
    const qs = new URLSearchParams(Object.entries(next).filter(([, v]) => v) as [string, string][]).toString();
    return `/timeline${qs ? `?${qs}` : ""}`;
  };
  const select = "border-2 border-ink bg-paper px-2 py-1 w-full";
  const label = "display text-xs tracking-wider uppercase text-ink-3 block mb-1";

  return (
    <>
      <header className="border-b-4 border-ink pb-3 mb-5">
        <div className="display text-sm tracking-[0.2em] text-red font-semibold uppercase">The Chronology</div>
        <h1 className="font-serif font-bold text-4xl md:text-5xl leading-none">Historical Timeline</h1>
        <p className="font-serif italic text-ink-2 mt-2">
          Championships, first victories, debuts, team formations, track openings and rule changes, {firstYear} to the present day.
        </p>
      </header>

      <div className="grid gap-8 lg:grid-cols-[16rem_1fr]">
        <aside className="space-y-5 text-sm">
          <section>
            <SectionHeading as="h3">By Decade</SectionHeading>
            <ul className="flex flex-wrap gap-x-3 gap-y-1 display">
              {decades.map((d) => (
                <li key={d}>
                  <Link className={decade === d ? "text-red font-bold" : "link"} href={link({ decade: String(d), from: undefined, to: undefined })}>{d}s</Link>
                </li>
              ))}
            </ul>
          </section>
          <form method="get" action="/timeline" className="space-y-3">
            <SectionHeading as="h3">Refine</SectionHeading>
            <div className="grid grid-cols-2 gap-2">
              <label><span className={label}>From</span><input className={select} name="from" inputMode="numeric" defaultValue={decade === null ? (sp.from ?? "") : ""} placeholder={String(firstYear)} /></label>
              <label><span className={label}>To</span><input className={select} name="to" inputMode="numeric" defaultValue={decade === null ? (sp.to ?? "") : ""} placeholder={String(u.currentYear)} /></label>
            </div>
            <label className="block"><span className={label}>Driver</span>
              <select className={select} name="driver" defaultValue={person?.slug ?? ""}>
                <option value="">All drivers</option>
                {drivers.map((d) => <option key={d.id} value={d.slug}>{displayName(d)}</option>)}
              </select>
            </label>
            <label className="block"><span className={label}>Team</span>
              <select className={select} name="team" defaultValue={team?.slug ?? ""}>
                <option value="">All teams</option>
                {teams.map((t) => <option key={t.id} value={t.slug}>{t.name}</option>)}
              </select>
            </label>
            <label className="block"><span className={label}>Track</span>
              <select className={select} name="track" defaultValue={track?.slug ?? ""}>
                <option value="">All tracks</option>
                {tracks.map((t) => <option key={t.id} value={t.slug}>{t.name}</option>)}
              </select>
            </label>
            <label className="block"><span className={label}>Manufacturer</span>
              <select className={select} name="make" defaultValue={make?.slug ?? ""}>
                <option value="">All manufacturers</option>
                {makes.map((m) => <option key={m.id} value={m.slug}>{m.name}</option>)}
              </select>
            </label>
            <label className="block"><span className={label}>Category</span>
              <select className={select} name="category" defaultValue={category ?? ""}>
                <option value="">All categories</option>
                {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="block"><span className={label}>Detail</span>
              <select className={select} name="detail" defaultValue={String(detail)}>
                {LEVELS.map((l) => <option key={l.v} value={l.v}>{l.label}</option>)}
              </select>
            </label>
            <div className="flex gap-3 items-center">
              <button className="btn" type="submit">Show</button>
              <Link className="link text-xs display tracking-wider" href="/timeline">Clear</Link>
            </div>
          </form>
        </aside>

        <div className="min-w-0">
          <p className="display text-xs tracking-wider uppercase text-ink-3 mb-4">
            {items.length} {items.length === 1 ? "entry" : "entries"}
            {yearFrom || yearTo ? ` · ${yearFrom ?? firstYear}–${yearTo ?? u.currentYear}` : ""}
            {person && ` · ${displayName(person)}`}
            {team && ` · ${team.name}`}
            {track && ` · ${track.name}`}
            {make && ` · ${make.name}`}
            {category && ` · ${CATEGORY_LABEL[category]}`}
          </p>
          {items.length ? (
            <TimelineList items={items} />
          ) : (
            <EmptyState title="Nothing recorded">No events in the archive match these filters yet.</EmptyState>
          )}
        </div>
      </div>
    </>
  );
}
