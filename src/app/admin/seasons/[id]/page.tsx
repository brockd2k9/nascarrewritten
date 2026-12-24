import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, Select, TextArea, TextField } from "@/components/admin/fields";
import { ResultsStatePill } from "@/components/admin/RaceTabs";
import { personOptions, teamOptions } from "@/lib/admin-options";
import { Card, CanonPill, EmptyRow, Notice, PageHeader, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { displayName, humanize } from "@/lib/format";
import { createAdjustmentAction, deleteAdjustmentAction, deleteSeasonAction, updateSeasonAction } from "../actions";
import { SeasonForm } from "../SeasonForm";
import { seasonLabel, seasonPath, SERIES_REF } from "@/lib/series";

export default async function EditSeasonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const season = await db.season.findUnique({
    where: { id },
    include: { series: SERIES_REF, races: { orderBy: { sequence: "asc" }, include: { track: { select: { name: true } }, _count: { select: { entries: true } } } } },
  });
  if (!season) notFound();
  const [adjustments, people, teams, standings] = await Promise.all([
    db.pointsAdjustment.findMany({
      where: { seasonId: id },
      include: { person: true, team: { select: { name: true } }, race: { select: { name: true, round: true } } },
      orderBy: { createdAt: "asc" },
    }),
    personOptions(),
    teamOptions(),
    db.standingsRow.findMany({ where: { seasonId: id, championship: "DRIVER", isFinal: true }, orderBy: { position: "asc" }, take: 5 }),
  ]);
  const titleTie = standings.filter((s) => s.position === 1).length > 1;
  const leaderNames = new Map(
    (await db.person.findMany({ where: { id: { in: standings.map((s) => s.driverId!).filter(Boolean) } } })).map((p) => [p.id, displayName(p)]),
  );
  const summary = await db.contentDocument.findFirst({ where: { kind: "SEASON_SUMMARY", seasonId: id }, select: { id: true, publishedRevisionId: true } });
  const entryCount = season.races.reduce((n, r) => n + r._count.entries, 0);
  return (
    <>
      <PageHeader
        title={seasonLabel(season).replace(/season$/, "Season")}
        kicker="Season"
        back={{ href: "/admin/seasons", label: "Seasons" }}
        actions={
          <>
            <Link className="btn btn-secondary" href={`/admin/seasons/${id}/drivers`}>Drivers, Numbers &amp; Teams</Link>
            <Link className="btn btn-secondary" href={seasonPath(season)} target="_blank">Public page ↗</Link>
            <ActionButton action={deleteSeasonAction.bind(null, id)} label="Delete" confirm={`Delete the ${seasonLabel(season)}${season.races.length ? `, its ${season.races.length} race(s) and all their results (${entryCount} entries)` : ""}?\n\nIts points adjustments are deleted too, and the statistics are recalculated. Written recaps and summaries are kept as unpublished documents.`} />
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
                    <td>
                      <Link className="link" href={`/admin/races/${r.id}`}>{r.name}</Link>
                      <div className="text-xs text-ink-3">{r.track.name}</div>
                      <Link className="text-[0.7rem] link" href={`/admin/races/${r.id}/results`}>results</Link> <ResultsStatePill state={r.resultsState} />
                    </td>
                    <td className="whitespace-nowrap text-xs">{formatPartialDate(r.date, r.datePrecision, "short") ?? "—"}</td>
                    <td><CanonPill status={r.canonStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card title="Standings (calculated)">
            {standings.length === 0 ? (
              <p className="text-sm text-ink-3">No published points-race results yet.</p>
            ) : (
              <table className="agate">
                <thead>
                  <tr><th className="r">Pos</th><th>Driver</th><th className="r">Points</th><th className="r" title="Confirmed points plus undocumented bonuses that are possible (pole, led a lap, most laps led). Not confirmed points.">Possible max</th><th>Tiebreak</th></tr>
                </thead>
                <tbody>
                  {standings.map((s) => (
                    <tr key={s.id}>
                      <td className="r">{s.position}{s.tied ? "T" : ""}</td>
                      <td>{leaderNames.get(s.driverId ?? "") ?? "?"}</td>
                      <td className="r num">{Number(s.points)}{s.unknownPointsRaces > 0 ? "†" : ""}</td>
                      <td className="r num text-ink-3">{Number(s.maxPoints) > Number(s.points) ? `≤ ${Number(s.maxPoints)}` : "—"}</td>
                      <td className="text-xs text-ink-3">{s.tiebreak ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {titleTie && <Notice tone="warn">The championship is tied after every tiebreaker. A title cannot be shared: no champion is awarded until you rule, and the season cannot be approved.</Notice>}
            <p className="text-xs text-ink-3 mt-2">“Possible max” is never counted: it shows what undocumented bonuses could add. † points unknown for at least one race.</p>
            <p className="text-xs text-ink-3 mt-2">
              {season.status === "COMPLETE" ? "Season complete: the leader is the champion." : "Season not marked complete: no champion is awarded yet."}{" "}
              <Link className="link" href={`${seasonPath(season)}/standings`} target="_blank">Full standings ↗</Link>
            </p>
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
      <div className="mt-6">
        <Card title="Points Adjustments">
          <p className="text-xs text-ink-3 mb-3">
            The only way to change a championship total other than through race results. Each adjustment needs a written reason, is recorded in the change
            history and recalculates the standings. Linked to a race, it applies from that round on; otherwise it applies to the final standings.
          </p>
          <table className="agate mb-4">
            <thead><tr><th>Championship</th><th>Driver / car</th><th>Race</th><th className="r">Points</th><th>Reason</th><th /></tr></thead>
            <tbody>
              {adjustments.length === 0 && <EmptyRow cols={6}>No adjustments.</EmptyRow>}
              {adjustments.map((a) => (
                <tr key={a.id}>
                  <td>{a.championship === "DRIVER" ? "Drivers" : "Owners"}</td>
                  <td>{a.person ? displayName(a.person) : `${a.team?.name ?? "?"} #${a.carNumber ?? "?"}`}</td>
                  <td className="text-xs">{a.race ? `Rd ${a.race.round ?? "—"} ${a.race.name}` : "Final standings"}</td>
                  <td className="r num">{a.delta > 0 ? `+${a.delta}` : a.delta}</td>
                  <td className="text-xs max-w-md">{a.reason}</td>
                  <td>
                    <ActionButton action={deleteAdjustmentAction.bind(null, id, a.id)} label="Remove" confirm="Remove this adjustment? The standings will be recalculated.">
                      <input name="_reason" placeholder="Reason (required)" className="field-input text-xs py-0.5!" aria-label="Reason for removing" />
                    </ActionButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <AdminForm action={createAdjustmentAction.bind(null, id)} submitLabel="Add adjustment" compact>
            <FieldRow cols={4}>
              <Select name="championship" label="Championship" required options={[{ value: "DRIVER", label: "Drivers" }, { value: "OWNER", label: "Owners (per car)" }]} defaultValue="DRIVER" />
              <NumberField name="delta" label="Points (+/−)" required />
              <Select name="raceId" label="Race (optional)" placeholder="— Final standings —" options={season.races.filter((r) => r.round !== null).map((r) => ({ value: r.id, label: `Rd ${r.round} ${r.name}` }))} />
            </FieldRow>
            <FieldRow cols={3}>
              <Select name="personId" label="Driver (drivers' championship)" placeholder="— Choose —" options={people.map((p) => ({ value: p.id, label: p.label }))} />
              <Select name="teamId" label="Team (owners' championship)" placeholder="— Choose —" options={teams.map((t) => ({ value: t.id, label: t.label }))} />
              <TextField name="carNumber" label="Car number (owners)" />
            </FieldRow>
            <TextArea name="reason" label="Reason (required)" required rows={2} />
          </AdminForm>
        </Card>
      </div>
    </>
  );
}
