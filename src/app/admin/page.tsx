import Link from "next/link";
import { Card, CanonPill, Notice, PageHeader, Pill } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { getUniverse } from "@/lib/universe";

export const metadata = { title: "Dashboard" };

const CANON = ["HISTORICAL", "ALTERED", "INVENTED", "UNREVIEWED"] as const;

export default async function AdminDashboard() {
  const u = await getUniverse();
  const [
    seasons,
    races,
    drivers,
    people,
    teams,
    tracks,
    makes,
    pointsSystems,
    entries,
    racesNoDate,
    racesNoLayout,
    seasonsNoPoints,
    completedNoResults,
    driversNoBirth,
    drafts,
    aiDrafts,
    raceCanon,
    personCanon,
    recent,
    lockedSeasons,
  ] = await Promise.all([
    db.season.count(),
    db.race.count(),
    db.person.count({ where: { roles: { has: "DRIVER" } } }),
    db.person.count(),
    db.team.count(),
    db.track.count(),
    db.manufacturer.count(),
    db.pointsSystem.count(),
    db.raceEntry.count(),
    db.race.count({ where: { date: null } }),
    db.race.count({ where: { layoutId: null } }),
    db.season.count({ where: { driverPointsSystemId: null } }),
    db.race.count({ where: { status: "COMPLETED", entries: { none: {} } } }),
    db.person.count({ where: { roles: { has: "DRIVER" }, birthDate: null } }),
    db.contentDocument.count({ where: { revisions: { some: { status: "DRAFT" } } } }),
    db.contentRevision.count({ where: { origin: "AI_ASSISTED", status: { in: ["DRAFT", "PENDING_REVIEW"] } } }),
    db.race.groupBy({ by: ["canonStatus"], _count: true }),
    db.person.groupBy({ by: ["canonStatus"], _count: true }),
    db.changeSet.findMany({ orderBy: { createdAt: "desc" }, take: 8, include: { author: { select: { name: true } }, _count: { select: { records: true } } } }),
    db.season.count({ where: { isLocked: true } }),
  ]);

  const canonRow = (rows: { canonStatus: string; _count: number }[]) =>
    Object.fromEntries(CANON.map((c) => [c, rows.find((r) => r.canonStatus === c)?._count ?? 0])) as Record<(typeof CANON)[number], number>;
  const rc = canonRow(raceCanon);
  const pc = canonRow(personCanon);
  const reviewedRaces = rc.HISTORICAL + rc.ALTERED + rc.INVENTED;
  const divergedShare = reviewedRaces ? Math.round(((rc.ALTERED + rc.INVENTED) / reviewedRaces) * 100) : null;

  const attention = [
    { n: completedNoResults, label: "completed races have no results entered", href: "/admin/races?filter=no-results" },
    { n: racesNoDate, label: "races have no date", href: "/admin/races?filter=no-date" },
    { n: racesNoLayout, label: "races have no track layout", href: "/admin/races?filter=no-layout" },
    { n: seasonsNoPoints, label: "seasons have no drivers' points system", href: "/admin/seasons" },
    { n: driversNoBirth, label: "drivers have an unknown birth date", href: "/admin/people?filter=no-birth" },
  ].filter((a) => a.n > 0);

  return (
    <>
      <PageHeader title="Dashboard" kicker="Archive administration" />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-6">
        {[
          { label: "Seasons", n: seasons, href: "/admin/seasons" },
          { label: "Races", n: races, href: "/admin/races" },
          { label: "Race entries", n: entries, href: "/admin/races" },
          { label: "Drivers", n: drivers, href: "/admin/people", sub: `${people} people in total` },
          { label: "Teams", n: teams, href: "/admin/teams" },
          { label: "Tracks", n: tracks, href: "/admin/tracks" },
          { label: "Manufacturers", n: makes, href: "/admin/manufacturers" },
          { label: "Points systems", n: pointsSystems, href: "/admin/points-systems" },
        ].map((s) => (
          <Link key={s.label} href={s.href} className="border border-ink bg-paper p-3 hover:bg-paper-2 block">
            <div className="display text-xs tracking-wider text-ink-3 font-semibold">{s.label}</div>
            <div className="display text-3xl font-bold num">{s.n.toLocaleString("en-US")}</div>
            {s.sub && <div className="text-xs text-ink-3">{s.sub}</div>}
          </Link>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Universe Clock" actions={<Link href="/admin/settings" className="text-xs text-gold-2 hover:underline">Change</Link>}>
          <p className="display text-2xl font-bold">{formatPartialDate(u.currentDate, "DAY")}</p>
          <p className="text-sm text-ink-2 mt-1">
            The public site treats {u.lastCompletedYear} as the latest completed season. Seasons after {u.currentYear}, people born
            after this date, and dated articles after it are hidden from the public. {lockedSeasons} season{lockedSeasons === 1 ? " is" : "s are"} locked.
          </p>
        </Card>

        <Card title="Needs Attention">
          {attention.length === 0 ? (
            <p className="text-sm text-ink-3">Nothing flagged. Checks run on: missing dates, layouts, points systems, results and birth dates.</p>
          ) : (
            <ul className="text-sm space-y-1">
              {attention.map((a) => (
                <li key={a.label}>
                  <Link href={a.href} className="link">
                    <strong className="num">{a.n}</strong> {a.label}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Editorial Queue" actions={<Link href="/admin/content" className="text-xs text-gold-2 hover:underline">Open</Link>}>
          <ul className="text-sm space-y-1">
            <li>
              <strong className="num">{drafts}</strong> document{drafts === 1 ? " has" : "s have"} unpublished drafts
            </li>
            <li>
              <strong className="num">{aiDrafts}</strong> AI-assisted draft{aiDrafts === 1 ? "" : "s"} awaiting your approval{" "}
              {aiDrafts > 0 && <Pill tone="warn">review required</Pill>}
            </li>
          </ul>
        </Card>

        <Card title="Alternate-History Balance (admin only)" actions={<Link href="/admin/divergence" className="text-xs text-gold-2 hover:underline">Ledger</Link>}>
          <table className="agate text-sm">
            <thead>
              <tr>
                <th></th>
                {CANON.map((c) => (
                  <th key={c} className="r"><CanonPill status={c} /></th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr><td>Races</td>{CANON.map((c) => <td key={c} className="r">{rc[c]}</td>)}</tr>
              <tr><td>People</td>{CANON.map((c) => <td key={c} className="r">{pc[c]}</td>)}</tr>
            </tbody>
          </table>
          <p className="text-xs text-ink-3 mt-2">
            {divergedShare === null
              ? "No races have been classified yet. Target: roughly 80% historical, 20% altered or invented."
              : `${divergedShare}% of classified races differ from real history (target ≈ 20%).`}
          </p>
        </Card>
      </div>

      <div className="mt-6">
        <Card title="Recent Changes" actions={<Link href="/admin/history" className="text-xs text-gold-2 hover:underline">Full history</Link>}>
          {recent.length === 0 ? (
            <Notice>No changes recorded yet. Every save you make will appear here.</Notice>
          ) : (
            <table className="agate">
              <thead><tr><th>When</th><th>Change</th><th>By</th><th className="r">Records</th></tr></thead>
              <tbody>
                {recent.map((c) => (
                  <tr key={c.id}>
                    <td className="whitespace-nowrap text-ink-3">{c.createdAt.toISOString().slice(0, 16).replace("T", " ")}</td>
                    <td><Link className="link" href={`/admin/history/${c.id}`}>{c.summary}</Link></td>
                    <td>{c.author?.name ?? "—"}</td>
                    <td className="r">{c._count.records}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </>
  );
}
