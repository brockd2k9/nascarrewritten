import Link from "next/link";
import { ActionButton } from "@/components/admin/ActionButton";
import { Card, Notice, PageHeader, Pill } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { displayName, humanize } from "@/lib/format";
import { getUniverse } from "@/lib/universe";
import { recheckAllAction } from "./actions";

export const metadata = { title: "Editorial Desk" };

type Checks = { errors: number; warnings: number } | null;

/**
 * The editor's desk: what needs attention (texts whose facts changed, drafts
 * waiting for approval) and what the archive does not cover yet.
 */
export default async function EditorialDesk({ searchParams }: { searchParams: Promise<{ checked?: string; flagged?: string }> }) {
  const { checked, flagged } = await searchParams;
  const u = await getUniverse();
  const [review, drafts, counts] = await Promise.all([
    db.contentDocument.findMany({
      where: { needsReview: true },
      orderBy: { updatedAt: "desc" },
      include: { reviewFlags: { where: { resolvedAt: null }, orderBy: { createdAt: "desc" }, take: 1 } },
    }),
    db.contentRevision.findMany({
      where: { status: { in: ["DRAFT", "PENDING_REVIEW"] } },
      orderBy: { updatedAt: "desc" },
      take: 100,
      select: { id: true, origin: true, updatedAt: true, checks: true, document: { select: { id: true, title: true, kind: true, publishedRevisionId: true } } },
    }),
    db.contentDocument.groupBy({ by: ["kind"], _count: { _all: true }, where: { publishedRevisionId: { not: null } } }),
  ]);

  // Coverage: what has a record but no published text yet.
  const premier = { isPremier: true };
  const [races, drivers, seasons, teams, tracks] = await Promise.all([
    db.race.findMany({
      where: { resultsState: "PUBLISHED", season: { series: premier, year: { lte: u.currentYear } }, content: { none: { kind: "RACE_RECAP", publishedRevisionId: { not: null } } } },
      orderBy: [{ season: { year: "desc" } }, { sequence: "asc" }],
      take: 12,
      select: { id: true, name: true, season: { select: { year: true } } },
    }),
    db.person.findMany({
      where: { entriesAsDriver: { some: { finishPosition: 1 } }, content: { none: { kind: "BIOGRAPHY", publishedRevisionId: { not: null } } } },
      orderBy: { lastName: "asc" },
      take: 12,
      select: { id: true, firstName: true, lastName: true, suffix: true },
    }),
    db.season.findMany({
      where: { status: "COMPLETE", series: premier, content: { none: { kind: "SEASON_SUMMARY", publishedRevisionId: { not: null } } } },
      orderBy: { year: "desc" },
      take: 12,
      select: { id: true, year: true },
    }),
    db.team.findMany({
      where: { entries: { some: { finishPosition: 1 } }, content: { none: { kind: "TEAM_HISTORY", publishedRevisionId: { not: null } } } },
      orderBy: { name: "asc" },
      take: 12,
      select: { id: true, name: true },
    }),
    db.track.findMany({
      where: { races: { some: { resultsState: "PUBLISHED" } }, content: { none: { kind: "TRACK_HISTORY", publishedRevisionId: { not: null } } } },
      orderBy: { name: "asc" },
      take: 12,
      select: { id: true, name: true },
    }),
  ]);
  const published = Object.fromEntries(counts.map((c) => [c.kind, c._count._all]));
  const coverage: { kind: string; label: string; items: { id: string; label: string }[] }[] = [
    { kind: "RACE_RECAP", label: "Races with results but no recap", items: races.map((r) => ({ id: r.id, label: `${r.season.year} ${r.name}` })) },
    { kind: "BIOGRAPHY", label: "Race winners without a biography", items: drivers.map((p) => ({ id: p.id, label: displayName(p) })) },
    { kind: "SEASON_SUMMARY", label: "Completed seasons without a summary", items: seasons.map((s) => ({ id: s.id, label: String(s.year) })) },
    { kind: "TEAM_HISTORY", label: "Winning teams without a history", items: teams.map((t) => ({ id: t.id, label: t.name })) },
    { kind: "TRACK_HISTORY", label: "Tracks without a history", items: tracks.map((t) => ({ id: t.id, label: t.name })) },
  ];

  return (
    <>
      <PageHeader
        title="Editorial Desk"
        kicker="Editorial"
        actions={<ActionButton action={recheckAllAction} label="Re-check all published text" variant="secondary" />}
      />
      {checked !== undefined && (
        <div className="mb-4"><Notice tone={Number(flagged) ? "warn" : "ok"}>Checked {checked} published texts against the record; {flagged} newly flagged.</Notice></div>
      )}
      <p className="text-sm text-ink-3 mb-4 max-w-3xl">
        Published texts are checked automatically whenever results, standings or records they depend on change. A text that no longer matches the record is flagged here
        until an editor corrects it or confirms it is still right.
      </p>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={`Needs Review (${review.length})`}>
          {review.length === 0 ? (
            <p className="text-sm text-ink-3 italic">Nothing flagged. Every published text matches the record.</p>
          ) : (
            <ul className="text-sm space-y-2">
              {review.map((d) => (
                <li key={d.id} className="border-b border-rule pb-2">
                  <Link className="link font-semibold" href={`/admin/content/${d.id}`}>{d.title}</Link> <span className="text-xs text-ink-3">{humanize(d.kind)}</span>
                  {d.reviewFlags[0] && <div className="text-xs text-ink-2">{d.reviewFlags[0].reason}</div>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={`Drafts Awaiting Approval (${drafts.length})`}>
          {drafts.length === 0 ? (
            <p className="text-sm text-ink-3 italic">No open drafts.</p>
          ) : (
            <ul className="text-sm space-y-2">
              {drafts.map((r) => {
                const c = r.checks as Checks;
                return (
                  <li key={r.id} className="border-b border-rule pb-2 flex flex-wrap items-center gap-1">
                    <Link className="link font-semibold" href={`/admin/content/${r.document.id}`}>{r.document.title}</Link>
                    <span className="text-xs text-ink-3">{humanize(r.document.kind)}</span>
                    {r.origin === "AI_ASSISTED" && <Pill tone="bad">generated</Pill>}
                    {r.document.publishedRevisionId && <Pill tone="muted">revision of published text</Pill>}
                    {c && (c.errors ? <Pill tone="bad">{c.errors} errors</Pill> : <Pill tone="ok">check passed</Pill>)}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <h2 className="display font-extrabold text-xl mt-8 mb-2">Coverage of the Archive</h2>
      <p className="text-sm text-ink-3 mb-3">
        Published: {["RACE_RECAP", "BIOGRAPHY", "SEASON_SUMMARY", "TEAM_HISTORY", "TRACK_HISTORY", "MANUFACTURER_HISTORY", "ARTICLE"].map((k) => `${published[k] ?? 0} ${humanize(k).toLowerCase()}${(published[k] ?? 0) === 1 ? "" : "s"}`).join(" · ")}
      </p>
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        {coverage.map((c) => (
          <Card key={c.kind} title={c.label}>
            {c.items.length === 0 ? (
              <p className="text-sm text-ink-3 italic">All covered.</p>
            ) : (
              <ul className="text-sm space-y-1">
                {c.items.map((i) => (
                  <li key={i.id} className="flex justify-between gap-2">
                    <span>{i.label}</span>
                    <Link className="link text-xs whitespace-nowrap" href={`/admin/content/new?kind=${c.kind}&target=${i.id}`}>Write →</Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
