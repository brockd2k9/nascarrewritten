import Link from "next/link";
import { CarBadge } from "@/components/ui/CarBadge";
import { Val } from "@/components/ui/Val";
import { formatPartialDate } from "@/lib/dates";
import { fmtInt } from "@/lib/format";
import type { Showcase } from "@/lib/queries/showcase";

const pts = (v: number | null) => (v === null ? null : Number.isInteger(v) ? fmtInt(v) : v.toFixed(1));

/** Dark feature panel: the champion of the latest season on file (or the points leader). */
export function ChampionHero({ s }: { s: Showcase }) {
  const c = s.champion;
  const leader = s.standings[0];
  return (
    <section className="hero-band relative overflow-hidden rounded-md text-paper p-6 md:p-8 min-h-[18rem] flex flex-col justify-between">
      <div className="hero-stripes" aria-hidden />
      {c?.car && (
        <div aria-hidden className="display absolute -right-4 -bottom-10 text-[13rem] md:text-[16rem] font-extrabold leading-none text-paper/[0.06] select-none">
          {c.car}
        </div>
      )}
      <div className="relative">
        <div className="display text-gold-2 font-bold tracking-[0.2em] text-sm">
          {c ? `${s.year} Champion` : `${s.year} Season`}
        </div>
        {c ? (
          <h1 className="display font-extrabold text-5xl md:text-7xl leading-[0.9] mt-2">
            {c.subject.href ? <Link href={c.subject.href} className="hover:text-gold-2">{c.subject.name}</Link> : c.subject.name}
          </h1>
        ) : (
          <h1 className="display font-extrabold text-5xl md:text-7xl leading-[0.9] mt-2">The {s.year} Season</h1>
        )}
        {!c && leader && (
          <p className="mt-2 text-paper/80">
            Points leader: <span className="font-semibold text-paper">{leader.subject.name}</span>
          </p>
        )}
      </div>
      {c && (
        <dl className="relative mt-6 grid grid-cols-4 max-w-lg gap-px bg-paper/15 rounded-sm overflow-hidden">
          {([["Points", pts(c.points)], ["Wins", fmtInt(c.wins)], ["Top 5", fmtInt(c.top5)], ["Poles", fmtInt(c.poles)]] as const).map(([k, v]) => (
            <div key={k} className="bg-chrome/70 px-3 py-2">
              <dt className="display text-[0.7rem] tracking-widest text-paper/60">{k}</dt>
              <dd className="display text-3xl font-bold num"><Val v={v} /></dd>
            </div>
          ))}
        </dl>
      )}
      <div className="relative mt-6 flex flex-wrap gap-2">
        <Link href={`/seasons/${s.year}`} className="btn-hero">{s.year} season</Link>
        <Link href={`/seasons/${s.year}/standings`} className="btn-hero btn-hero-ghost">Full standings</Link>
      </div>
    </section>
  );
}

/** White standings card: the top ten after the latest round on file. */
export function StandingsCard({ s }: { s: Showcase }) {
  return (
    <section className="card overflow-hidden flex flex-col">
      <div className="card-head">
        <span>{s.final ? `${s.year} Final Standings` : `${s.year} Standings`}</span>
        <Link href={`/seasons/${s.year}/standings`} className="text-xs text-red hover:underline">All →</Link>
      </div>
      <ol className="divide-y divide-rule text-sm flex-1">
        {s.standings.map((r) => (
          <li key={`${r.position}-${r.subject.name}`} className="flex items-center gap-2 px-3 py-1.5">
            <span className={`display w-6 text-right font-bold num ${r.position === 1 ? "text-red" : "text-ink-3"}`}>{r.position}</span>
            <span className="w-8 flex justify-center"><CarBadge n={r.car} tone={r.position === 1 ? "red" : "dark"} /></span>
            <span className="flex-1 truncate font-semibold">
              {r.subject.href ? <Link className="hover:text-red" href={r.subject.href}>{r.subject.name}</Link> : r.subject.name}
            </span>
            <span className="display font-bold num w-12 text-right">{pts(r.points) ?? "—"}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** A card per race: round, date, track, winner and pole. */
export function RaceWinners({ s }: { s: Showcase }) {
  return (
    <section>
      <div className="flex items-end justify-between mb-3">
        <h2 className="section-title">{s.year} Race Winners</h2>
        <Link href={`/seasons/${s.year}`} className="display text-sm font-semibold tracking-wider text-red hover:underline">Full schedule →</Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {s.races.map((r) => (
          <Link key={r.id} href={r.href} className="card card-hover group block overflow-hidden">
            <div className="h-1 bg-red" />
            <div className="p-3">
              <div className="display text-xs tracking-wider text-ink-3 flex justify-between">
                <span>{r.round ? `Round ${r.round}` : "Non-points"}</span>
                <span>{formatPartialDate(r.date, r.datePrecision as never, "short") ?? "Date unknown"}</span>
              </div>
              <div className="display font-bold text-lg leading-tight mt-1 group-hover:text-red">{r.name}</div>
              <div className="text-xs text-ink-3 truncate">{[r.track.name !== r.name ? r.track.name : null, r.laps ? `${r.laps} laps` : null].filter(Boolean).join(" · ")}</div>
              <div className="mt-3 flex items-center gap-2">
                <CarBadge n={r.winner?.car} tone="red" />
                <div className="min-w-0">
                  <div className="display text-[0.65rem] tracking-widest text-ink-3">Winner</div>
                  <div className="font-semibold text-sm truncate">{r.winner?.name ?? <Val v={null} />}</div>
                </div>
              </div>
              <div className="mt-2 text-xs text-ink-3 border-t border-rule pt-2">
                Pole: <span className="text-ink-2">{r.pole?.name ?? "—"}</span>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
