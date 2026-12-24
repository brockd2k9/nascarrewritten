import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, Select, TextField } from "@/components/admin/fields";
import { DataStatusPill, RaceTabs, ResultsStatePill } from "@/components/admin/RaceTabs";
import { Card, EmptyRow, Notice, PageHeader } from "@/components/admin/ui";
import { carModelOptions, manufacturerOptions, personOptions, teamOptions } from "@/lib/admin-options";
import { db } from "@/lib/db";
import { displayName, fmtDecimal } from "@/lib/format";
import { DATA_CATEGORY_LABELS, type ResultStatus } from "@/lib/validation/results";
import { analyzeOneRace } from "@/stats/db";
import { DATA_CATEGORIES } from "@/stats/types";
import { addReliefAction, deleteReliefAction, publishResultsAction, removeDriverFromRaceAction, quickCreateDriverAction, quickCreateTeamAction, saveResultsAction, unpublishResultsAction } from "./actions";
import { ResultsGrid, type GridRow } from "./ResultsGrid";
import { racePath, seasonLabel, SERIES_REF } from "@/lib/series";

export const metadata = { title: "Results" };

const SAVED: Record<string, string> = {
  "1": "Saved. The change has been recorded in the change history.",
  removed: "The driver was removed from this race.",
  published: "Results published. All statistics, standings and records were recalculated.",
  withdrawn: "Results withdrawn to draft. Statistics were recalculated without this race.",
};

export default async function ResultsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const race = await db.race.findUnique({
    where: { id },
    include: {
      season: { include: { series: SERIES_REF, driverPointsSystem: { select: { name: true } } } },
      track: { select: { name: true } },
      entries: {
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        include: {
          driver: true,
          substituteFor: true,
          team: { select: { id: true } },
          crewChief: true,
          reliefDrivers: { include: { person: true } },
        },
      },
    },
  });
  if (!race) notFound();
  const [people, teams, manufacturers, models, analysis] = await Promise.all([personOptions(), teamOptions(), manufacturerOptions(), carModelOptions(), analyzeOneRace(db, id)]);
  const personLabel = new Map(people.map((p) => [p.id, p.label]));
  const teamLabel = new Map(teams.map((t) => [t.id, t.label]));
  const pts = (n: number | null | undefined) => (n === null || n === undefined ? "" : fmtDecimal(n, Number.isInteger(n) ? 0 : 2) ?? "");

  const rows: GridRow[] = race.entries.map((e) => {
    const p = analysis?.points.get(e.id);
    return {
      key: e.id,
      id: e.id,
      finishPosition: e.finishPosition?.toString() ?? "",
      startPosition: e.startPosition?.toString() ?? "",
      qualifyingPosition: e.qualifyingPosition?.toString() ?? "",
      driverId: e.driverId,
      driverText: e.driverId ? (personLabel.get(e.driverId) ?? "") : (e.recordedDriverName ?? ""),
      substituteForId: e.substituteForId,
      substituteText: e.substituteForId ? (personLabel.get(e.substituteForId) ?? "") : "",
      carNumber: e.carNumber ?? "",
      teamId: e.teamId,
      teamText: e.teamId ? (teamLabel.get(e.teamId) ?? "") : "",
      manufacturerId: e.manufacturerId ?? "",
      carModelId: e.carModelId ?? "",
      crewChiefId: e.crewChiefId,
      crewChiefText: e.crewChiefId ? (personLabel.get(e.crewChiefId) ?? "") : "",
      qualifyingSpeedMph: e.qualifyingSpeedMph?.toString() ?? "",
      lapsCompleted: e.lapsCompleted?.toString() ?? "",
      lapsLed: e.lapsLed?.toString() ?? "",
      ledLap: e.ledLap === true ? "yes" : e.ledLap === false ? "no" : "",
      entryOutcome: e.entryOutcome as ResultStatus,
      finishStatusText: e.finishStatusText ?? "",
      prizeMoney: e.prizeMoney?.toString() ?? "",
      pointsEligible: e.pointsEligible,
      sponsor: e.sponsor ?? "",
      notes: e.notes ?? "",
      // Confirmed points; undocumented bonuses that could add more are shown as "≤ max".
      points: p?.applicable ? (p.driver === null ? "?" : p.driverMax !== null && p.driverMax > p.driver ? `${pts(p.driver)} (≤${pts(p.driverMax)})` : pts(p.driver)) : "",
    };
  });
  const version = `${race.updatedAt.getTime()}-${race.entries.map((e) => e.updatedAt.getTime()).join(".")}`;
  const issues = analysis?.analysis.stat.issues ?? [];
  const errors = issues.filter((i) => i.level === "error");
  const warnings = issues.filter((i) => i.level === "warning");
  const published = race.resultsState === "PUBLISHED";
  const entryLabel = (e: (typeof race.entries)[number]) =>
    `${e.carNumber ? `#${e.carNumber} ` : ""}${e.driver ? displayName(e.driver) : (e.recordedDriverName ?? "?")}${e.finishPosition ? ` (P${e.finishPosition})` : ""}`;
  const relief = race.entries.flatMap((e) => e.reliefDrivers.map((r) => ({ ...r, entry: e })));

  return (
    <>
      <PageHeader
        title={race.name}
        kicker={`${race.season.year} · ${race.round ? `Round ${race.round}` : "Non-points"} · ${race.track.name}`}
        back={{ href: `/admin/races?season=${race.seasonId}`, label: `${seasonLabel(race.season)} races` }}
        actions={
          <>
            <ResultsStatePill state={race.resultsState} />
            {published ? (
              <ActionButton action={unpublishResultsAction.bind(null, id)} label="Withdraw to draft" confirm="Withdraw these results? The race will disappear from public results and statistics.">
                <input name="_reason" required placeholder="Reason (required)" className="field-input text-sm py-0.5!" aria-label="Reason for withdrawing" />
              </ActionButton>
            ) : (
              <ActionButton
                action={publishResultsAction.bind(null, id)}
                label="Validate & publish"
                variant="primary"
                confirm="Publish these results? They become public and every statistic is recalculated."
              />
            )}
            <Link className="btn btn-secondary btn-sm" href={racePath(race)} target="_blank">Public page ↗</Link>
          </>
        }
      />
      <RaceTabs raceId={id} active="results" />
      {saved && (
        <div className="mb-4">
          <Notice tone="ok">{SAVED[saved] ?? SAVED["1"]}</Notice>
        </div>
      )}
      {race.season.isLocked && (
        <div className="mb-4">
          <Notice tone="warn">
            The {race.season.year} season is locked. To correct these results, <Link className="link" href={`/admin/seasons/${race.seasonId}`}>unlock the season</Link> with a reason first.
          </Notice>
        </div>
      )}
      {published && !race.season.isLocked && (
        <div className="mb-4">
          <Notice>
            These results are published. Saving is a correction: it needs a reason, must leave the race valid, and recalculates every statistic in the same
            transaction. The previous values stay in the <Link className="link" href="/admin/history">change history</Link>.
          </Notice>
        </div>
      )}
      {race.status !== "COMPLETED" && (
        <div className="mb-4">
          <Notice tone="warn">This race&apos;s status is {race.status.toLowerCase()}. Set it to completed on the Race tab before publishing results.</Notice>
        </div>
      )}
      {!analysis?.hasPointsSystem && analysis?.pointsRace && (
        <div className="mb-4">
          <Notice tone="warn">
            The {race.season.year} season has no points system, so points cannot be calculated. <Link className="link" href={`/admin/seasons/${race.seasonId}`}>Assign one</Link>.
          </Notice>
        </div>
      )}

      <ResultsGrid
        key={version}
        action={saveResultsAction.bind(null, id)}
        initialRows={rows}
        people={people}
        teams={teams}
        manufacturers={manufacturers}
        models={models}
        published={published}
        locked={race.season.isLocked}
        quickDriver={quickCreateDriverAction}
        quickTeam={quickCreateTeamAction}
      />

      {!race.season.isLocked && race.entries.some((e) => e.driverId) && (
        <div className="mt-8 max-w-2xl">
          <Card title="Remove a Driver">
            <p className="text-sm mb-3">
              Takes a driver out of this race as if they had not been there. Cars behind move up a place. Save any changes in the grid first. To take them out of every race,
              use the <Link className="link" href={`/admin/seasons/${race.seasonId}/drivers`}>season&apos;s drivers</Link>.
            </p>
            <ActionButton action={removeDriverFromRaceAction.bind(null, id)} label="Remove from this race" confirm="Remove this driver from the race?">
              <select name="personId" required defaultValue="" className="field-input" aria-label="Driver to remove">
                <option value="" disabled>— Choose a driver —</option>
                {race.entries.filter((e) => e.driverId).map((e) => <option key={e.id} value={e.driverId!}>{entryLabel(e)}</option>)}
              </select>
              <input name="_reason" defaultValue="Did not race" className="field-input" aria-label="Reason" />
            </ActionButton>
          </Card>
        </div>
      )}

      <div className="mt-8 grid gap-6 xl:grid-cols-2">
        <Card title={`Validation — ${errors.length} error${errors.length === 1 ? "" : "s"}, ${warnings.length} warning${warnings.length === 1 ? "" : "s"}`}>
          {issues.length === 0 ? (
            <p className="text-sm text-ok">No problems found in the saved results.</p>
          ) : (
            <ul className="text-sm space-y-1">
              {errors.map((i, n) => (
                <li key={`e${n}`} className="text-red">✗ {i.message}</li>
              ))}
              {warnings.map((i, n) => (
                <li key={`w${n}`} className="text-warn">! {i.message}</li>
              ))}
            </ul>
          )}
          <p className="text-xs text-ink-3 mt-3">Checked against the last saved version. Errors block publishing; warnings do not.</p>
        </Card>
        <Card title="Data Completeness">
          <table className="agate">
            <thead><tr><th>Category</th><th>Status</th><th>Gaps found in the data</th></tr></thead>
            <tbody>
              {DATA_CATEGORIES.map((c) => {
                const x = analysis?.analysis.stat.completeness[c];
                return (
                  <tr key={c}>
                    <td>{DATA_CATEGORY_LABELS[c]}</td>
                    <td>{x && <DataStatusPill status={x.status} />}{x && !x.set && <span className="text-[0.65rem] text-ink-3"> (auto)</span>}</td>
                    <td className="text-xs text-ink-3">{x?.gaps.join("; ") || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="text-xs text-ink-3 mt-2">
            Set the assessed status per category on the <Link className="link" href={`/admin/races/${id}/race-day`}>Race-day page</Link>. Unset categories are
            derived from the data: no data → Unknown, gaps → Incomplete, no gaps → Provisional.
          </p>
        </Card>
      </div>

      <div className="mt-6">
        <Card title="Relief Drivers">
          <p className="text-xs text-ink-3 mb-3">
            A relief driver took over a car during the race. Official credit (start, finish, points, statistics) stays with the starting driver; relief stints are
            recorded here for the record only. A driver who replaced the entered driver <em>before</em> the start is entered in the grid as the driver, with
            &ldquo;Sub. for&rdquo; naming the original driver.
          </p>
          <table className="agate mb-4">
            <thead><tr><th>Car / starter</th><th>Relief driver</th><th className="r">From lap</th><th className="r">To lap</th><th className="r">Laps</th><th>Notes</th><th /></tr></thead>
            <tbody>
              {relief.length === 0 && <EmptyRow cols={7}>No relief drivers recorded.</EmptyRow>}
              {relief.map((r) => (
                <tr key={r.id}>
                  <td>{entryLabel(r.entry)}</td>
                  <td>{displayName(r.person)}</td>
                  <td className="r">{r.fromLap ?? "—"}</td>
                  <td className="r">{r.toLap ?? "—"}</td>
                  <td className="r">{r.lapsDriven ?? "—"}</td>
                  <td className="text-xs">{r.notes}</td>
                  <td><ActionButton action={deleteReliefAction.bind(null, id, r.id)} label="Remove" confirm="Remove this relief stint?" /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {race.entries.some((e) => e.entryOutcome !== "DID_NOT_QUALIFY" && e.entryOutcome !== "WITHDRAWN" && e.entryOutcome !== "DID_NOT_START") && (
            <AdminForm action={addReliefAction.bind(null, id)} submitLabel="Add relief driver" compact>
              <FieldRow cols={3}>
                <Select
                  name="entryId"
                  label="Car (starter)"
                  required
                  placeholder="— Choose —"
                  options={race.entries.filter((e) => !["DID_NOT_QUALIFY", "WITHDRAWN", "DID_NOT_START"].includes(e.entryOutcome)).map((e) => ({ value: e.id, label: entryLabel(e) }))}
                />
                <Select name="personId" label="Relief driver" required placeholder="— Choose —" options={people.map((p) => ({ value: p.id, label: p.label }))} />
                <TextField name="notes" label="Notes" />
              </FieldRow>
              <FieldRow cols={3}>
                <NumberField name="fromLap" label="From lap" />
                <NumberField name="toLap" label="To lap" />
                <NumberField name="lapsDriven" label="Laps driven" />
              </FieldRow>
            </AdminForm>
          )}
        </Card>
      </div>
    </>
  );
}
