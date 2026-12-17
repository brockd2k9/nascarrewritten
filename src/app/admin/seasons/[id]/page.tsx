import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { Card, CanonPill, EmptyRow, Notice, PageHeader, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { humanize } from "@/lib/format";
import { deleteSeasonAction, updateSeasonAction } from "../actions";
import { SeasonForm } from "../SeasonForm";

export default async function EditSeasonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const season = await db.season.findUnique({
    where: { id },
    include: { races: { orderBy: { sequence: "asc" }, include: { track: { select: { name: true } }, _count: { select: { entries: true } } } } },
  });
  if (!season) notFound();
  const summary = await db.contentDocument.findFirst({ where: { kind: "SEASON_SUMMARY", seasonId: id }, select: { id: true, publishedRevisionId: true } });
  return (
    <>
      <PageHeader
        title={`${season.year} Season`}
        kicker="Season"
        back={{ href: "/admin/seasons", label: "Seasons" }}
        actions={
          <>
            <Link className="btn btn-secondary" href={`/seasons/${season.year}`} target="_blank">Public page ↗</Link>
            <ActionButton action={deleteSeasonAction.bind(null, id)} label="Delete" confirm="Delete this season?" />
          </>
        }
      />
      <SavedNotice saved={saved} />
      {season.isLocked && (
        <div className="mb-4">
          <Notice tone="warn">
            This season is <strong>locked</strong> ({season.lockReason}). Its races cannot be changed. To unlock, untick
            &ldquo;Lock this season&rdquo; and give a reason for the change.
          </Notice>
        </div>
      )}
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <SeasonForm action={updateSeasonAction.bind(null, id)} season={season} />
        <div className="space-y-6">
          <Card title="Schedule" actions={<Link href={`/admin/races/new?season=${id}`} className="text-xs text-gold-2 hover:underline">Add race</Link>}>
            <table className="agate">
              <thead><tr><th className="r">#</th><th className="r">Rd</th><th>Race</th><th>Date</th><th></th></tr></thead>
              <tbody>
                {season.races.length === 0 && <EmptyRow cols={5}>No races yet.</EmptyRow>}
                {season.races.map((r) => (
                  <tr key={r.id}>
                    <td className="r text-ink-3">{r.sequence}</td>
                    <td className="r">{r.round ?? "—"}</td>
                    <td><Link className="link" href={`/admin/races/${r.id}`}>{r.name}</Link><div className="text-xs text-ink-3">{r.track.name}</div></td>
                    <td className="whitespace-nowrap text-xs">{formatPartialDate(r.date, r.datePrecision, "short") ?? "—"}</td>
                    <td><CanonPill status={r.canonStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card title="Season Summary">
            {summary ? (
              <p className="text-sm">
                {summary.publishedRevisionId ? "Published. " : "Not yet published. "}
                <Link className="link" href={`/admin/content/${summary.id}`}>Open in editor</Link>
              </p>
            ) : (
              <p className="text-sm">
                No summary yet. <Link className="link" href={`/admin/content/new?kind=SEASON_SUMMARY&target=${id}`}>Start one</Link>
              </p>
            )}
            <p className="text-xs text-ink-3 mt-2">Status: {humanize(season.status)}</p>
          </Card>
        </div>
      </div>
    </>
  );
}
