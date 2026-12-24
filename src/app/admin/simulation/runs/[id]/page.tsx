import Link from "next/link";
import { DecisionPill } from "@/components/admin/canon";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { Checkbox, Select, TextArea } from "@/components/admin/fields";
import { ProgressBar, SimulatedBanner, StatusPill, label } from "@/components/admin/simulation";
import { Card, Notice, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import type { SimulationReport, SimulationSnapshot } from "@/simulation/run";
import type { RaceSimResult } from "@/simulation/types";
import { MODEL_VERSION } from "@/simulation/types";
import { describeRepeated, repeatedCarNumbers } from "@/simulation/duplicates";
import { formatInterval } from "@/simulation/interval";
import { whyNotApplicable } from "@/domain/sim-apply";
import { withSeconds } from "@/domain/sim-intervals";
import {
  applyRunAction,
  archiveRunAction,
  cancelRunAction,
  decideRunAction,
  reproduceRunAction,
  rerunAction,
  retryRunAction,
  submitRunAction,
  writeArticlesAction, formStorylinesAction,
} from "../../actions";
import { AutoRefresh } from "../../AutoRefresh";
import { SEASON_REF, seasonLabel } from "@/lib/series";

export const metadata = { title: "Simulation" };
/** Approving a season enters it in the archive; the articles and the published-writing check then run after the response (Next `after`), within this limit. */
export const maxDuration = 300;

const CLASS_TONE: Record<string, "ok" | "warn" | "bad" | "muted" | "ink"> = {
  MECHANICAL_FAILURE: "muted",
  DRIVER_ERROR: "warn",
  RACING_INCIDENT: "warn",
  CONTACT: "bad",
  CAUTION: "ink",
  RESTART: "muted",
  WEATHER: "muted",
  PIT: "muted",
  SAFETY: "bad",
};

function RaceSection({ race, people, showEvents, runRaceId }: { race: RaceSimResult; people: Record<string, { name: string; slug: string }>; showEvents: boolean; runRaceId: string | null }) {
  const byKey = new Map(race.results.map((r) => [r.key, r]));
  const name = (key: string | null) => (key ? (byKey.get(key)?.driverName ?? key) : "—");
  const factors = new Map(race.factors.map((f) => [f.key, f]));
  const grid = [...race.results].filter((r) => r.startPosition != null).sort((a, b) => a.startPosition! - b.startPosition!);
  const repeated = repeatedCarNumbers(race.results);
  const repeatedSet = new Set(repeated.map((r) => r.carNumber));
  const hasSpeeds = race.results.some((r) => r.qualifyingSpeedMph != null);
  return (
    <section id={race.key} className="scroll-mt-4 space-y-3">
      <h2 className="display text-xl font-bold border-b-2 border-ink">
        {race.key} · {race.name}
      </h2>
      <p className="text-sm">
        Winner <strong>{name(race.winnerKey)}</strong> · pole {name(race.poleKey)} ({race.poleMethod.toLowerCase()}) · {race.actualLaps}/{race.scheduledLaps} laps
        {race.shortened && <> · <Pill tone="warn">shortened</Pill> {race.shortenedReason}</>} · {race.cautions} cautions for {race.cautionLaps} laps · {race.leadChanges} lead changes among {race.leaders} leaders
      </p>
      {race.assumptions.length > 0 && (
        <details>
          <summary className="text-sm link cursor-pointer">Simulation assumptions ({race.assumptions.length})</summary>
          <ul className="text-xs list-disc pl-5 mt-1 space-y-0.5">{race.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </details>
      )}
      {repeated.length > 0 && (
        <Notice tone="warn">
          <strong>Repeated car numbers:</strong> {describeRepeated(repeated)}. Each was simulated as a separate car. If a number is a typo, correct the
          entry list
          {runRaceId ? (
            <>
              {" "}(<Link className="link" href={`/admin/races/${runRaceId}/results`}>this race&apos;s entries</Link>)
            </>
          ) : null}{" "}
          or the participant list, then re-run.
        </Notice>
      )}
      <table className="agate" aria-label={`${race.name} results`}>
        <thead><tr><th>Fin</th><th>St</th><th>Q</th>{hasSpeeds && <th title="Simulated time-trial speed">Q speed</th>}<th>Car</th><th>Driver</th><th>Team</th><th>Make</th><th>Laps</th><th title="Behind the winner: seconds on the lead lap, else laps">Interval</th><th>Led</th><th>Status</th><th>Pts</th><th>Owner pts</th><th title="Pace index derived from ratings">Pace</th></tr></thead>
        <tbody>
          {race.results.map((r) => {
            const f = factors.get(r.key);
            return (
              <tr key={r.key}>
                <td className="num">{r.finishPosition ?? "—"}</td>
                <td className="num">{r.startPosition ?? "—"}</td>
                <td className="num">{r.qualifyingPosition ?? "—"}</td>
                {hasSpeeds && <td className="num">{r.qualifyingSpeedMph != null ? r.qualifyingSpeedMph.toFixed(3) : "—"}</td>}
                <td className={`num${r.carNumber && repeatedSet.has(r.carNumber.trim()) ? " bg-gold-2/30 font-semibold" : ""}`}>{r.carNumber ?? "—"}</td>
                <td>{r.personId && people[r.personId] ? <Link className="link" href={`/admin/simulation/ratings/driver/${r.personId}`}>{r.driverName}</Link> : r.driverName}</td>
                <td className="text-xs">{r.teamName ?? "—"}</td>
                <td className="text-xs">{r.manufacturerName ?? "—"}</td>
                <td className="num">{r.lapsCompleted ?? "—"}</td>
                <td className="num">{formatInterval(r)}</td>
                <td className="num">{r.lapsLed || ""}</td>
                <td className="text-xs">{r.outcome === "DID_NOT_QUALIFY" ? "DNQ" : r.status}</td>
                <td className="num">{r.driverPoints ?? "—"}</td>
                <td className="num">{r.ownerPoints ?? "—"}</td>
                <td className="num text-xs" title={f?.unknownRatings.length ? `Unknown (neutral used): ${f.unknownRatings.join(", ")}` : undefined}>
                  {f ? f.pace.toFixed(3) : "—"}{f?.unknownRatings.length ? "*" : ""}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-xs text-ink-3">
        * some ratings unknown; the neutral value was used (hover for the list).
        {hasSpeeds && " Q speed: simulated time-trial speed in mph; the pole runs the reference speed named in the assumptions. Not a historical speed."}
        {" Interval: behind the winner, in simulated seconds on the lead lap, otherwise in laps. Where no real speed is on file for the track, the seconds use an estimated lap time."}
      </p>
      <details>
        <summary className="text-sm link cursor-pointer">Starting grid and lap leaders</summary>
        <div className="grid gap-4 md:grid-cols-2 mt-2">
          <table className="agate"><thead><tr><th>Pos</th><th>Driver</th>{hasSpeeds && <th>Q speed</th>}</tr></thead><tbody>{grid.map((r) => <tr key={r.key}><td className="num">{r.startPosition}</td><td>{r.driverName}</td>{hasSpeeds && <td className="num">{r.qualifyingSpeedMph != null ? r.qualifyingSpeedMph.toFixed(3) : "—"}</td>}</tr>)}</tbody></table>
          <table className="agate"><thead><tr><th>Laps</th><th>Leader</th></tr></thead><tbody>{race.lapLeaders.map((l, i) => <tr key={i}><td className="num">{l.fromLap}–{l.toLap}</td><td>{name(l.key)}</td></tr>)}</tbody></table>
        </div>
      </details>
      {showEvents && (
        <details>
          <summary className="text-sm link cursor-pointer">Events ({race.events.length})</summary>
          <p className="text-xs text-ink-3 mt-1">Every event is simulated. Contact is classified as contact or a racing incident; the simulator never labels a collision intentional.</p>
          <table className="agate mt-1" aria-label={`${race.name} events`}>
            <thead><tr><th>Lap</th><th>Class</th><th>Event</th><th>What happened</th></tr></thead>
            <tbody>
              {race.events.map((e) => (
                <tr key={e.seq}>
                  <td className="num">{e.lap}</td>
                  <td><Pill tone={CLASS_TONE[e.classification] ?? "muted"}>{label(e.classification)}</Pill></td>
                  <td className="text-xs">{label(e.type)}</td>
                  <td className="text-xs">
                    {e.description}
                    {Object.keys(e.context).length > 0 && (
                      <details><summary className="cursor-pointer text-ink-3">context and effects</summary><pre className="text-[0.7rem] whitespace-pre-wrap">{JSON.stringify({ context: e.context, effects: e.effects }, null, 1)}</pre></details>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  );
}

export default async function RunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; race?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const run = await db.simulationRun.findUnique({
    where: { id },
    include: {
      job: true,
      createdBy: { select: { name: true } },
      reviewedBy: { select: { name: true } },
      appliedBy: { select: { name: true } },
      race: { select: { id: true, name: true } },
      season: SEASON_REF,
      reproducedFrom: { select: { id: true, title: true } },
      reproductions: { select: { id: true, title: true, status: true, validation: true }, orderBy: { createdAt: "desc" } },
      consequences: { orderBy: { createdAt: "asc" }, select: { id: true, kind: true, title: true, status: true } },
    },
  });
  if (!run) notFound();
  const snap = run.inputSnapshot as unknown as SimulationSnapshot;
  const report = run.report ? await withSeconds(run) : null;
  const validation = run.validation as unknown as (SimulationReport["validation"] & { reproduction: { originalRunId: string; matches: boolean } | null }) | null;
  const notApplicable = report ? whyNotApplicable(run) : null;
  const deaths = (report?.races ?? []).flatMap((r) => r.events.filter((e) => e.type === "FATALITY").map((e) => ({ name: r.results.find((c) => c.key === e.carKeys[0])?.driverName ?? "A driver", personId: r.results.find((c) => c.key === e.carKeys[0])?.personId ?? null, race: r.name, lap: e.lap })));
  // After entry: what the death took the driver out of, and published races that still list the driver.
  const afterDeaths = run.appliedAt
    ? await Promise.all(
        deaths
          .filter((d) => d.personId)
          .map(async (d) => {
            const p = await db.person.findUnique({ where: { id: d.personId! }, select: { deathDate: true } });
            if (!p?.deathDate) return { ...d, withdrawn: 0, published: [] as { id: string; name: string; year: number }[] };
            const later = { OR: [{ date: { gt: p.deathDate } }, { date: null, season: { year: { gt: p.deathDate.getUTCFullYear() } } }] };
            const [withdrawn, published] = await Promise.all([
              db.raceEntry.count({ where: { driverId: d.personId!, entryOutcome: "WITHDRAWN", race: later } }),
              db.race.findMany({ where: { ...later, resultsState: "PUBLISHED", entries: { some: { driverId: d.personId!, entryOutcome: { notIn: ["WITHDRAWN", "DID_NOT_START"] } } } }, select: { id: true, name: true, season: SEASON_REF }, orderBy: { date: "asc" } }),
            ]);
            return { ...d, withdrawn, published: published.map((r) => ({ id: r.id, name: r.name, year: r.season.year })) };
          }),
      )
    : [];
  // Articles written from this run (newest revision per document).
  const articleRevs = run.appliedAt
    ? await db.contentRevision.findMany({
        where: { aiContext: { path: ["runId"], equals: id } },
        orderBy: { createdAt: "desc" },
        select: { documentId: true, status: true, document: { select: { title: true, kind: true, slug: true, publishedRevisionId: true } } },
      })
    : [];
  const articles = [...new Map(articleRevs.map((r) => [r.documentId, r])).values()];
  const formed = await db.storyline.findMany({ where: { sourceRunId: id }, select: { id: true, title: true, decision: true }, orderBy: { createdAt: "asc" } });
  const active = run.job && (run.job.status === "QUEUED" || run.job.status === "RUNNING");
  const races = report?.races ?? [];
  const oneRace = sp.race ? races.filter((r) => r.key === sp.race) : races;
  const many = races.length > 1;

  return (
    <>
      <PageHeader
        title={run.title}
        kicker={`${run.type.toLowerCase()} simulation · ${run.seasonYear} · seed ${run.seed} · model ${run.modelVersion}`}
        back={{ href: "/admin/simulation/runs", label: "Simulation History" }}
        actions={
          report ? (
            <>
              <a className="btn btn-secondary" href={`/admin/simulation/runs/${id}/export?format=json`}>Export JSON</a>
              <a className="btn btn-secondary" href={`/admin/simulation/runs/${id}/export?format=csv`}>Export CSV</a>
            </>
          ) : undefined
        }
      />
      <SavedNotice saved={sp.saved} />
      <SimulatedBanner>
        {run.status === "APPROVED"
          ? run.appliedAt
            ? "Approved and entered in the archive as canon: these results are now the race's published results, and the statistics were recalculated. Published writing about the race is flagged for review; it is never rewritten automatically."
            : notApplicable
              ? `Approved. Nothing was entered in the archive: ${notApplicable}`
              : "Approved, but not yet entered in the archive (it was approved before approval entered results). Use “Add to the archive” to make it canon."
          : undefined}
      </SimulatedBanner>

      <div className="grid gap-6 xl:grid-cols-[3fr_1fr]">
        <div className="space-y-6 min-w-0">
          {run.status === "FAILED" && <Notice tone="warn">{run.errorMessage ?? run.job?.error ?? "The simulation failed."} Nothing was stored for it except this record.</Notice>}
          {!report && !active && run.status !== "FAILED" && <Notice>No results yet.</Notice>}
          {active && (
            <Card title="Progress">
              <p className="text-sm mb-2"><StatusPill status={run.job!.status} /> {run.job!.message}</p>
              <ProgressBar value={run.job!.progress} total={run.job!.total} />
              <div className="mt-2"><AutoRefresh /></div>
            </Card>
          )}

          {report && (
            <>
              {validation && (
                <Notice tone={validation.ok ? "ok" : "warn"}>
                  {validation.ok ? "Validation passed: every race has a complete, consistent classification and was scored by the archive's points engine." : "Validation found problems; this run cannot be submitted for review."}
                  {validation.reproduction && (
                    <div className="mt-1">
                      Reproduction of <Link className="link" href={`/admin/simulation/runs/${validation.reproduction.originalRunId}`}>the original run</Link>:{" "}
                      {validation.reproduction.matches ? <strong>identical results.</strong> : <strong className="text-red">results differ.</strong>}
                    </div>
                  )}
                  {[...validation.errors, ...validation.warnings].length > 0 && (
                    <ul className="list-disc pl-5 text-xs mt-1">{[...validation.errors.map((e) => `Error: ${e}`), ...validation.warnings.map((w) => `Warning: ${w}`)].map((m, i) => <li key={i}>{m}</li>)}</ul>
                  )}
                </Notice>
              )}

              {many && (
                <section>
                  <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Simulated championship</h2>
                  <p className="text-sm text-ink-2 mb-2">Scored with {report.pointsSystem ?? "the season's points system"} by the archive&apos;s points engine. Not the archive&apos;s standings.</p>
                  <table className="agate" aria-label="Simulated driver standings">
                    <thead><tr><th>Pos</th><th>Driver</th><th>Pts</th><th>Behind</th><th>Starts</th><th>Wins</th><th>Top 5</th><th>Led</th></tr></thead>
                    <tbody>
                      {report.driverStandings.map((s) => (
                        <tr key={`${s.driverId}-${s.name}`}>
                          <td className="num">{s.position}{s.tied ? "T" : ""}</td>
                          <td>{s.name}</td>
                          <td className="num font-semibold">{s.points}</td>
                          <td className="num">{s.behind ? `−${s.behind}` : "—"}</td>
                          <td className="num">{s.starts}</td>
                          <td className="num">{s.wins || ""}</td>
                          <td className="num">{s.top5 || ""}</td>
                          <td className="num">{s.lapsLed || ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <details className="mt-2">
                    <summary className="text-sm link cursor-pointer">Owner standings and points leader by round</summary>
                    <div className="grid gap-4 md:grid-cols-2 mt-2">
                      <table className="agate"><thead><tr><th>Pos</th><th>Entry</th><th>Pts</th></tr></thead><tbody>{report.ownerStandings.map((s, i) => <tr key={i}><td className="num">{s.position}</td><td>{s.name}</td><td className="num">{s.points}</td></tr>)}</tbody></table>
                      <table className="agate"><thead><tr><th>Round</th><th>Leader</th><th>Pts</th></tr></thead><tbody>{report.leaderByRound.map((l) => <tr key={l.raceKey}><td className="num">{l.round}</td><td>{l.name}</td><td className="num">{l.points}</td></tr>)}</tbody></table>
                    </div>
                  </details>
                  <form method="get" className="flex items-end gap-2 mt-4 text-sm">
                    <label>
                      <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Show race</span>
                      <select name="race" defaultValue={sp.race ?? ""} className="field-input">
                        <option value="">All races</option>
                        {races.map((r) => <option key={r.key} value={r.key}>{r.key} · {r.name}</option>)}
                      </select>
                    </label>
                    <button className="btn btn-sm" type="submit">Show</button>
                  </form>
                </section>
              )}

              {(report.storylines.length > 0 || report.mechanisms.length > 0) && (
                <section>
                  <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Observations</h2>
                  {report.storylines.length > 0 && <ul className="list-disc pl-5 text-sm space-y-0.5">{report.storylines.map((s, i) => <li key={i}>{s}</li>)}</ul>}
                  <p className="text-xs text-ink-3 mt-2">Observations describe simulated results only. They are not news, not canon and not anyone&apos;s motives.</p>
                  {report.mechanisms.length > 0 && (
                    <details className="mt-2">
                      <summary className="text-sm link cursor-pointer">Mechanisms carried between races</summary>
                      <ul className="list-disc pl-5 text-xs mt-1">{report.mechanisms.map((m, i) => <li key={i}>{m}</li>)}</ul>
                    </details>
                  )}
                </section>
              )}

              {(snap.storylines?.length || snap.relationships.length) ? (
                <section>
                  <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Storylines and Rivalries in This Run</h2>
                  {(snap.storylines ?? []).length > 0 && (
                    <ul className="text-sm space-y-0.5 mb-2">
                      {snap.storylines!.map((st) => (
                        <li key={st.id}>
                          <Link className="link" href={`/admin/storylines/${st.id}#simulator`}>{st.title}</Link>
                          <span className="text-xs text-ink-3"> · {st.kind.toLowerCase()} · {st.personIds.map((p) => snap.people[p]?.name ?? p).join(", ")}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {(() => {
                    const pairs = snap.relationships.filter((r, i, all) => all.findIndex((x) => x.id === r.id) === i);
                    return pairs.length > 0 ? (
                      <ul className="text-sm space-y-0.5">
                        {pairs.map((r) => (
                          <li key={r.id}>
                            {snap.people[r.fromId]?.name ?? r.fromId} – {snap.people[r.toId]?.name ?? r.toId}:{" "}
                            {r.id.startsWith("storyline:") ? (
                              <span>rivalry from the storyline, values unknown</span>
                            ) : (
                              <Link className="link" href={`/admin/simulation/relationships/${r.id}`}>{r.type.toLowerCase().replace(/_/g, " ")}</Link>
                            )}
                            <span className="text-xs text-ink-3"> · tension {r.tension ?? "unknown"}, respect {r.respect ?? "unknown"}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null;
                  })()}
                  <p className="text-xs text-ink-3 mt-2">As they stood when the run was set up. Rivals race a little harder and close battles between them are somewhat more likely to end in contact; never certain, never intentional. What happened is proposed as storyline beats and relationship changes under Consequences.</p>
                </section>
              ) : null}

              {oneRace.map((r) => <RaceSection key={r.key} race={r} people={snap.people} showEvents={!many || !!sp.race || races.length <= 4} runRaceId={snap.races.find((x) => x.config.key === r.key)?.config.archiveRaceId ?? null} />)}
            </>
          )}
        </div>

        <div className="space-y-6">
          <Card title="Status">
            <p className="text-sm"><StatusPill status={run.status} /></p>
            <ul className="text-xs text-ink-2 mt-2 space-y-0.5">
              <li>Created {run.createdAt.toISOString().slice(0, 16).replace("T", " ")}{run.createdBy ? ` by ${run.createdBy.name}` : ""}</li>
              {run.startedAt && <li>Started {run.startedAt.toISOString().slice(0, 16).replace("T", " ")}</li>}
              {run.completedAt && <li>Completed {run.completedAt.toISOString().slice(0, 16).replace("T", " ")}</li>}
              {run.job && <li>Job attempt {run.job.attempt} · {run.job.status.toLowerCase()}</li>}
              {run.reviewedAt && <li>Reviewed {run.reviewedAt.toISOString().slice(0, 10)}{run.reviewedBy ? ` by ${run.reviewedBy.name}` : ""}</li>}
              {run.appliedAt && <li>Entered in the archive {run.appliedAt.toISOString().slice(0, 10)}{run.appliedBy ? ` by ${run.appliedBy.name}` : ""}</li>}
              {run.archivedAt && <li>Archived {run.archivedAt.toISOString().slice(0, 10)}</li>}
            </ul>
            {run.reviewNote && <p className="text-sm mt-2 whitespace-pre-line">{run.reviewNote}</p>}
            <div className="mt-3 flex flex-col gap-2">
              {active && <ActionButton action={cancelRunAction.bind(null, id)} label="Cancel" confirm="Cancel this simulation?" />}
              {run.status === "FAILED" && run.job && <ActionButton action={retryRunAction.bind(null, id)} label="Retry" variant="primary" />}
              {run.status === "APPROVED" && !run.appliedAt && !notApplicable && (
                <ActionButton
                  action={applyRunAction.bind(null, id)}
                  label="Add to the archive"
                  variant="primary"
                  confirm="Enter these simulated results in the archive as canon? They replace the race's current results (the old ones stay in the change history), are published on the site, and the statistics are recalculated."
                />
              )}
              {run.status === "COMPLETED" && validation?.ok && <ActionButton action={submitRunAction.bind(null, id)} label="Submit for review" variant="primary" />}
            </div>
            {afterDeaths.map((d) => (
              <Notice key={d.personId} tone={d.published.length ? "warn" : "ok"}>
                {d.name} died after an accident in the {d.race}. Withdrawn from {d.withdrawn} later race{d.withdrawn === 1 ? "" : "s"} still to be run.
                {d.published.length > 0 && (
                  <>
                    {" "}Later races with published results still list the driver and need to be simulated again:{" "}
                    {d.published.map((r, i) => (
                      <span key={r.id}>{i ? ", " : ""}<Link className="link" href={`/admin/races/${r.id}`}>{r.year} {r.name}</Link></span>
                    ))}
                    .
                  </>
                )}
              </Notice>
            ))}
            {deaths.length > 0 && ["COMPLETED", "AWAITING_REVIEW"].includes(run.status) && (
              <Notice tone="warn">
                This run includes a fatal accident: {deaths.map((d) => `${d.name} (${d.race}, lap ${d.lap})`).join("; ")}.{" "}
                {notApplicable ? "" : "Approving it records the death on the driver's record (the race's date and track), the driver's later entries in this season do not start, the driver is withdrawn from every later race still to be run in later seasons, and the news reports it. Reject the run and simulate again with another seed if that is not the history you want."}
              </Notice>
            )}
            {run.status === "AWAITING_REVIEW" && (
              <div className="mt-3">
                <AdminForm action={decideRunAction.bind(null, id)} submitLabel="Record review" compact>
                  <Select name="decision" label="Decision" options={[{ value: "APPROVED", label: notApplicable ? "Approve" : "Approve and enter in the archive" }, { value: "REJECTED", label: "Reject" }]} />
                  <TextArea name="note" label="Note (required to reject)" rows={2} />
                  {deaths.length > 0 && <Checkbox name="confirmDeaths" label={`I approve the death${deaths.length > 1 ? "s" : ""} of ${deaths.map((d) => d.name).join(" and ")}`} hint="Required to approve a run with a fatal accident." />}
                </AdminForm>
                <p className="text-xs text-ink-3 mt-1">{notApplicable
                    ? `Approval marks the run as accepted and lets its consequence proposals be decided. It enters nothing in the archive: ${notApplicable}`
                    : "Approval makes the run canon: its results replace the race's current results (kept in the change history), are published on the site, and the statistics are recalculated, all in one step. Consequence proposals still need their own decisions."}</p>
              </div>
            )}
            {["COMPLETED", "FAILED", "AWAITING_REVIEW", "APPROVED", "REJECTED"].includes(run.status) && (
              <details className="mt-3">
                <summary className="text-sm link cursor-pointer">Archive…</summary>
                <div className="mt-2">
                  <AdminForm action={archiveRunAction.bind(null, id)} submitLabel="Archive" compact>
                    <TextArea name="note" label="Why (optional)" rows={2} />
                  </AdminForm>
                </div>
              </details>
            )}
          </Card>

          {run.status === "APPROVED" && run.appliedAt && (
            <Card title="Articles">
              {articles.length ? (
                <ul className="text-sm space-y-1">
                  {articles.map((a) => (
                    <li key={a.documentId}>
                      <Link className="link" href={`/admin/content/${a.documentId}`}>{a.document.title}</Link>{" "}
                      <Pill tone={a.document.publishedRevisionId ? "ok" : "warn"}>{a.document.publishedRevisionId ? "published" : "draft"}</Pill>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-2">
                  {run.articlesAt
                    ? "No articles were written."
                    : Date.now() - run.appliedAt.getTime() < 10 * 60_000
                      ? "The newsroom is writing the articles now. Reload this page in a minute or two."
                      : "The articles have not been written yet."}
                </p>
              )}
              {run.articlesNote && <p className="text-xs text-ink-2 mt-2 whitespace-pre-line">{run.articlesNote}</p>}
              <div className="mt-2">
                <ActionButton action={writeArticlesAction.bind(null, id)} label={run.articlesAt ? "Write the articles again" : "Write the articles"} variant="secondary" />
              </div>
              <p className="text-xs text-ink-3 mt-1">Race recaps, race reports, first wins, points-lead changes, approved rivalries that met on track, and the season recap once the season is complete. Written from the archive&apos;s facts, fact-checked, and published; one that fails the check stays a draft.</p>
            </Card>
          )}

          {run.status === "APPROVED" && run.appliedAt && (
            <Card title="Storylines Formed">
              {formed.length ? (
                <ul className="text-sm space-y-1">
                  {formed.map((st) => (
                    <li key={st.id}>
                      <Link className="link" href={`/admin/storylines/${st.id}`}>{st.title}</Link> <DecisionPill decision={st.decision} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-2">None formed.</p>
              )}
              <div className="mt-2">
                <ActionButton action={formStorylinesAction.bind(null, id)} label="Look for storylines again" variant="secondary" />
              </div>
              <p className="text-xs text-ink-3 mt-1">
                When the run entered the archive: a first career win, a first championship, a close title fight, a dominant season, and on-track rivals (repeated contact or
                battles for the win) not yet on record. Each is a proposal with its first beat; approve, edit or reject it. One already formed, or rejected, is never formed again.
              </p>
            </Card>
          )}

          <Card title="Reproduce">
            <p className="text-xs text-ink-2 mb-2">
              Inputs checksum <span className="num">{run.inputChecksum}</span>
              {run.resultChecksum && <><br />Results checksum <span className="num">{run.resultChecksum}</span></>}
            </p>
            <div className="flex flex-col gap-2">
              {run.resultChecksum && run.modelVersion === MODEL_VERSION && <ActionButton action={reproduceRunAction.bind(null, id)} label="Reproduce exactly" variant="secondary" />}
              <ActionButton action={rerunAction.bind(null, id)} label="Re-run with current data" variant="secondary" />
            </div>
            <p className="text-xs text-ink-3 mt-2">Reproduce uses the stored inputs, seed and model version, and checks the results are identical. Re-run uses the same configuration and seed with today&apos;s ratings, eras and relationships.</p>
            {run.reproducedFrom && <p className="text-xs mt-2">Reproduction of <Link className="link" href={`/admin/simulation/runs/${run.reproducedFrom.id}`}>{run.reproducedFrom.title}</Link></p>}
            {run.reproductions.length > 0 && (
              <ul className="text-xs mt-2 space-y-0.5">
                {run.reproductions.map((r) => {
                  const v = r.validation as { reproduction?: { matches: boolean } } | null;
                  return <li key={r.id}><Link className="link" href={`/admin/simulation/runs/${r.id}`}>Reproduction</Link> <StatusPill status={r.status} /> {v?.reproduction ? (v.reproduction.matches ? "identical" : "differs") : ""}</li>;
                })}
              </ul>
            )}
          </Card>

          <Card title="Consequence proposals">
            {run.consequences.length === 0 ? (
              <p className="text-sm text-ink-3">None.</p>
            ) : (
              <ul className="text-sm space-y-1">
                {run.consequences.map((c) => <li key={c.id}><StatusPill status={c.status} /> <Link className="link" href={`/admin/simulation/consequences/${c.id}`}>{c.title}</Link></li>)}
              </ul>
            )}
            <p className="text-xs text-ink-3 mt-2">A proposal can be approved only after this run is approved. Approval goes through the change history; nothing is applied automatically.</p>
          </Card>

          <Card title="Inputs">
            <ul className="text-xs space-y-0.5">
              <li>Archive source: {run.race ? <Link className="link" href={`/admin/races/${run.race.id}`}>{run.race.name}</Link> : run.season ? seasonLabel(run.season) : "custom"}</li>
              <li>Era: {snap.era.eraName ?? "none on file (model defaults)"}</li>
              <li>Points: {snap.points.systemName ?? "none (unscored)"}</li>
              <li>Relationships in force: {snap.relationships.length}</li>
              <li>Universe date: {snap.universeDate.slice(0, 10)}</li>
              <li>Races: {snap.races.length} · cars in first race: {snap.races[0]?.cars.length ?? 0}</li>
            </ul>
            {report && report.assumptions.length > 0 && (
              <details className="mt-2">
                <summary className="text-xs link cursor-pointer">Run-level assumptions ({report.assumptions.length})</summary>
                <ul className="list-disc pl-4 text-xs mt-1">{report.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
              </details>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
