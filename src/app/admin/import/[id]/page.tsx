import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { Card, Notice, PageHeader, Pill } from "@/components/admin/ui";
import { db } from "@/lib/db";
import type { ChangeView, RaceOutcome } from "@/import/apply";
import type { ImportIssue } from "@/import/bundle";
import { parseCsv } from "@/import/csv";
import { DEFAULT_OPTIONS, kindLabel, type ImportOptions, type RefDecision } from "@/import/plan";
import { IMPORT_TYPE_BY_ID, IMPORT_TYPES, tableFromJson } from "@/import/registry";
import type { ImportReport, RefView } from "@/import/service";
import { approveImport, cancelImport, rollbackImport, runAnalysis, saveFileSettings, saveImportOptions, saveRaceDecisions, saveRefDecisions } from "../actions";
import { STATUS_LABEL, STATUS_TONE } from "../status";

export const metadata = { title: "Import" };

const STEPS = [
  { id: "map", label: "1 · Files & columns" },
  { id: "resolve", label: "2 · Match records" },
  { id: "review", label: "3 · Preview & approve" },
  { id: "done", label: "4 · Result" },
] as const;

export default async function ImportBatchPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ step?: string }> }) {
  const { id } = await params;
  const { step: rawStep } = await searchParams;
  const b = await db.importBatch.findUnique({
    where: { id },
    include: { files: { orderBy: { sortOrder: "asc" } }, createdBy: { select: { name: true } }, approvedBy: { select: { name: true } } },
  });
  if (!b) notFound();
  const report = b.report as unknown as ImportReport | null;
  const finished = ["COMMITTED", "FAILED", "CANCELLED", "ROLLED_BACK"].includes(b.status);
  const step = rawStep && STEPS.some((s) => s.id === rawStep) ? rawStep : finished ? "done" : report ? "review" : "map";
  const locked = finished && b.status !== "FAILED";

  return (
    <>
      <PageHeader title={b.label} kicker="Import" back={{ href: "/admin/import", label: "All imports" }} actions={<Pill tone={STATUS_TONE[b.status]}>{STATUS_LABEL[b.status]}</Pill>} />
      <nav className="flex flex-wrap gap-1 mb-5 border-b border-rule">
        {STEPS.map((s) => (
          <Link key={s.id} href={`/admin/import/${b.id}?step=${s.id}`} className={`display text-sm px-3 py-1.5 border-b-4 -mb-px ${s.id === step ? "border-red font-bold" : "border-transparent text-ink-3 hover:text-ink"}`}>
            {s.label}
          </Link>
        ))}
        <span className="ml-auto text-xs text-ink-3 self-center">
          Uploaded {b.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC by {b.createdBy?.name ?? "—"}
          {report && <> · <a className="link" href={`/admin/import/${b.id}/report.csv`}>Download report (CSV)</a></>}
        </span>
      </nav>

      {b.status === "FAILED" && b.error && (
        <div className="mb-4">
          <Notice tone="warn">
            <strong>The last commit attempt failed and nothing was written.</strong>
            <pre className="whitespace-pre-wrap text-xs mt-1">{b.error}</pre>
          </Notice>
        </div>
      )}

      {step === "map" && <MapStep batch={b} locked={locked} />}
      {step === "resolve" && <ResolveStep batchId={b.id} report={report} locked={locked} />}
      {step === "review" && <ReviewStep batch={b} report={report} locked={locked} />}
      {step === "done" && <DoneStep batch={b} report={report} />}
    </>
  );
}

// ───────────── step 1: files and column mapping ─────────────

type Batch = NonNullable<Awaited<ReturnType<typeof db.importBatch.findUnique<{ where: { id: string }; include: { files: true; createdBy: { select: { name: true } }; approvedBy: { select: { name: true } } } }>>>>;

function preview(f: Batch["files"][number]): null | { error: string } | { headers: string[]; rows: (string | number | boolean | null)[][] } {
  try {
    if (f.type === "season") return null;
    const t = f.format === "JSON" ? tableFromJson(JSON.parse(f.content)) : parseCsv(f.content);
    return { headers: t.headers, rows: t.rows.slice(0, 3) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

function MapStep({ batch, locked }: { batch: Batch; locked: boolean }) {
  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-3 max-w-3xl">
        Check what each file contains and which field each column holds. Columns were matched automatically by name; unmatched columns are ignored.
        Required fields are marked <span className="text-red">*</span>.
      </p>
      {batch.files.map((f) => {
        const def = IMPORT_TYPE_BY_ID.get(f.type);
        const p = preview(f);
        const mapping = (f.mapping as Record<string, string> | null) ?? {};
        return (
          <Card key={f.id} title={`${f.filename} — ${def?.label ?? f.type}${f.rowCount ? ` · ${f.rowCount} rows` : ""}`}>
            {!locked && (
              <div className="mb-3">
                <AdminForm action={saveFileSettings.bind(null, batch.id, f.id)} submitLabel="Change type" compact>
                  <select name="type" defaultValue={f.type} className="field-input max-w-sm">
                    {IMPORT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </AdminForm>
              </div>
            )}
            {f.type === "season" && <p className="text-sm">A full-season JSON file: no column mapping needed.</p>}
            {p && "error" in p && <Notice tone="warn">This file could not be read: {p.error}</Notice>}
            {p && "headers" in p && def && (
              <AdminForm action={saveFileSettings.bind(null, batch.id, f.id)} submitLabel="Save column mapping" compact>
                <div className="overflow-x-auto">
                  <table className="agate text-xs">
                    <thead><tr><th>Column in file</th><th>Imports as</th><th>First values</th></tr></thead>
                    <tbody>
                      {p.headers.map((h, i) => (
                        <tr key={h}>
                          <td className="font-semibold whitespace-nowrap">{h}</td>
                          <td>
                            <select name={`col:${h}`} defaultValue={mapping[h] ?? ""} disabled={locked} className="field-input py-0.5!" aria-label={`Field for column ${h}`}>
                              <option value="">— ignore —</option>
                              {def.fields.map((fd) => <option key={fd.key} value={fd.key}>{fd.label}{fd.required ? " *" : ""}</option>)}
                            </select>
                          </td>
                          <td className="text-ink-3">{p.rows.map((r) => String(r[i] ?? "")).filter(Boolean).join(" · ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {def.fields.filter((fd) => fd.required && !Object.values(mapping).includes(fd.key)).map((fd) => (
                  <div key={fd.key} className="text-xs text-red">No column is mapped to the required field “{fd.label}”.</div>
                ))}
              </AdminForm>
            )}
          </Card>
        );
      })}
      {!locked && (
        <div className="flex gap-3 items-start">
          <ActionButton action={runAnalysis.bind(null, batch.id, "resolve")} label="Run dry run →" variant="primary" />
          <ActionButton action={cancelImport.bind(null, batch.id)} label="Cancel import" confirm="Cancel this import? Nothing has been written." variant="secondary" />
        </div>
      )}
    </div>
  );
}

// ───────────── step 2: entity matching ─────────────

const decisionValue = (d: RefDecision | null) => (!d ? "" : d.action === "existing" ? `existing:${d.id}` : d.action === "same-as" ? `same-as:${d.key}` : d.action);

function statusPill(r: RefView) {
  if (r.resolution === null) return <Pill tone="bad">decision needed</Pill>;
  if (r.decision) return <Pill tone="ink">decided</Pill>;
  if (r.resolution.action === "existing") return <Pill tone="ok">matched</Pill>;
  if (r.resolution.action === "create") return <Pill tone="warn">new</Pill>;
  return <Pill>name only</Pill>;
}

function RefRow({ r, locked }: { r: RefView; locked: boolean }) {
  const current = decisionValue(r.decision);
  const name = `ref:${r.key}`;
  const suggested = r.suggested ? (r.suggested.action === "existing" ? "matches an existing record" : r.suggested.action === "create" ? "create a new record" : "record the name only") : null;
  return (
    <tr>
      <td className="align-top">
        <div className="font-semibold">{r.written || <em>(blank)</em>}</div>
        <div className="text-xs text-ink-3">
          {kindLabel(r.kind)} · {r.occurrences}× {r.years.length ? `· ${r.years[0]}${r.years.length > 1 ? `–${r.years[r.years.length - 1]}` : ""}` : ""} {r.roles.length ? `· ${r.roles.join(", ").toLowerCase()}` : ""}
        </div>
        <div className="mt-1">{statusPill(r)}</div>
        {r.message && <div className="text-xs text-ink-3 mt-1">{r.message}</div>}
        {r.notes.map((n) => <div key={n} className="text-xs text-warn mt-1">⚠ {n}</div>)}
      </td>
      <td className="align-top">
        <fieldset disabled={locked} className="space-y-1 text-sm">
          <legend className="sr-only">Decision for {r.written}</legend>
          <label className="flex gap-2"><input type="radio" name={name} value="" defaultChecked={current === ""} /> <span>Automatic{suggested ? ` (${suggested})` : " — not possible, choose below"}</span></label>
          {r.candidates.map((c) => (
            <label key={c.id} className="flex gap-2">
              <input type="radio" name={name} value={`existing:${c.id}`} defaultChecked={current === `existing:${c.id}`} />
              <span>
                Same as <strong>{c.label}</strong> <span className="text-xs text-ink-3">({c.score}%: {c.reasons.join("; ")})</span>
              </span>
            </label>
          ))}
          {r.incomingDuplicates.map((c) => (
            <label key={c.id} className="flex gap-2">
              <input type="radio" name={name} value={`same-as:${c.id}`} defaultChecked={current === `same-as:${c.id}`} />
              <span>Same {kindLabel(r.kind).toLowerCase()} as “{c.label}” in this import <span className="text-xs text-ink-3">({c.reasons.join("; ")})</span></span>
            </label>
          ))}
          {r.kind !== "layout" && (
            <label className="flex gap-2"><input type="radio" name={name} value="create" defaultChecked={current === "create"} /> <span>Create a new {kindLabel(r.kind).toLowerCase()}</span></label>
          )}
          {r.kind === "layout" && (
            <label className="flex gap-2"><input type="radio" name={name} value="create" defaultChecked={current === "create"} /> <span>Add this configuration to the track</span></label>
          )}
          {(r.kind === "person" || r.kind === "layout") && (
            <label className="flex gap-2">
              <input type="radio" name={name} value="name-only" defaultChecked={current === "name-only"} />
              <span>{r.kind === "person" ? "Keep the name as written, linked to nobody (identity unknown)" : "Record no configuration"}</span>
            </label>
          )}
          {(r.kind === "person" || r.kind === "team" || r.kind === "track" || r.kind === "make") && (
            <label className="flex gap-2 items-center text-xs">
              <span className="text-ink-3">…or link to the existing record with URL slug</span>
              <input name={`slug:${r.key}`} className="field-input py-0.5! max-w-48" placeholder="e.g. richard-petty" />
            </label>
          )}
        </fieldset>
      </td>
    </tr>
  );
}

function ResolveStep({ batchId, report, locked }: { batchId: string; report: ImportReport | null; locked: boolean }) {
  if (!report) return <NeedsAnalysis batchId={batchId} next="resolve" />;
  const needs = report.refs.filter((r) => r.resolution === null || r.decision || r.status === "possible" || r.status === "ambiguous" || r.incomingDuplicates.length > 0);
  const created = report.refs.filter((r) => !needs.includes(r) && r.resolution?.action === "create");
  const matched = report.refs.filter((r) => !needs.includes(r) && !created.includes(r));
  const table = (rows: RefView[]) => (
    <table className="agate">
      <thead><tr><th className="w-1/3">As written in the files</th><th>Decision</th></tr></thead>
      <tbody>{rows.map((r) => <RefRow key={r.key} r={r} locked={locked} />)}</tbody>
    </table>
  );
  return (
    <AdminForm action={saveRefDecisions.bind(null, batchId)} submitLabel="Save decisions and re-run dry run">
      <input type="hidden" name="_next" value="resolve" />
      <p className="text-sm text-ink-3 max-w-3xl">
        Every driver, owner, team, track, configuration, make and model named in the files is matched against the archive. Only exact matches
        (same full name or a recorded alias, no conflicting birth year) are accepted automatically. Uncertain matches are never merged: decide each one here.
      </p>
      <Card title={`Needs your decision or check (${needs.length})`}>
        {needs.length ? table(needs) : <p className="text-sm">Nothing uncertain. 🏁</p>}
      </Card>
      <Card title={`New records to be created (${created.length})`}>
        {created.length ? (
          <details>
            <summary className="cursor-pointer text-sm">Show {created.length} new records — check none of them already exists under another name</summary>
            {table(created)}
          </details>
        ) : <p className="text-sm">None.</p>}
      </Card>
      <Card title={`Matched to existing records (${matched.length})`}>
        {matched.length ? (
          <details>
            <summary className="cursor-pointer text-sm">Show {matched.length} exact matches</summary>
            {table(matched)}
          </details>
        ) : <p className="text-sm">None.</p>}
      </Card>
    </AdminForm>
  );
}

function NeedsAnalysis({ batchId, next }: { batchId: string; next: string }) {
  return (
    <div className="space-y-3">
      <Notice>No dry run yet. The dry run reads the archive and simulates the import without saving anything.</Notice>
      <ActionButton action={runAnalysis.bind(null, batchId, next)} label="Run dry run" variant="primary" />
    </div>
  );
}

// ───────────── step 3: preview and approval ─────────────

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));
const HIDDEN_FIELDS = new Set(["updatedAt", "createdAt", "sortOrder", "slug"]);

function ChangeList({ changes }: { changes: ChangeView[] }) {
  return (
    <ul className="text-xs space-y-1">
      {changes.map((c, i) => (
        <li key={i}>
          <Pill tone={c.op === "CREATE" ? "ok" : c.op === "DELETE" ? "bad" : "warn"}>{c.op === "CREATE" ? "add" : c.op === "DELETE" ? "remove" : "change"}</Pill>{" "}
          {c.type.replace(/([a-z])([A-Z])/g, "$1 $2")}: <strong>{c.label}</strong>
          {c.fields && c.fields.filter((f) => !HIDDEN_FIELDS.has(f.field)).length > 0 && (
            <span className="text-ink-3">
              {" — "}
              {c.fields.filter((f) => !HIDDEN_FIELDS.has(f.field)).map((f) => `${f.field}: ${show(f.before)} → ${show(f.after)}`).join("; ")}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function IssueList({ issues, level }: { issues: ImportIssue[]; level: ImportIssue["level"] }) {
  const list = issues.filter((i) => i.level === level);
  if (!list.length) return null;
  const tone = level === "error" ? "bad" : level === "warning" ? "warn" : "muted";
  return (
    <details open={level === "error"} className="mb-3">
      <summary className="cursor-pointer display text-sm font-semibold">
        <Pill tone={tone}>{list.length}</Pill> {level === "error" ? "Errors (block the import)" : level === "warning" ? "Warnings (check before approving)" : "Notes"}
      </summary>
      <table className="agate text-xs mt-1">
        <thead><tr><th>Where</th><th>Message</th></tr></thead>
        <tbody>
          {list.slice(0, 500).map((i, n) => (
            <tr key={n}>
              <td className="whitespace-nowrap text-ink-3">{i.origin ? `${i.origin.file}${i.origin.row ? `, row ${i.origin.row}` : i.origin.path ? `, ${i.origin.path}` : ""}` : "—"}</td>
              <td>{i.message}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {list.length > 500 && <p className="text-xs">…and {list.length - 500} more in the downloadable report.</p>}
    </details>
  );
}

const OUTCOME_TONE: Record<RaceOutcome["outcome"], "ok" | "warn" | "bad" | "muted" | "ink"> = { created: "ok", updated: "warn", identical: "muted", skipped: "muted", refused: "bad" };

function ReviewStep({ batch, report, locked }: { batch: Batch; report: ImportReport | null; locked: boolean }) {
  if (!report) return <NeedsAnalysis batchId={batch.id} next="review" />;
  const options = { ...DEFAULT_OPTIONS, ...(batch.options as unknown as ImportOptions) };
  const types = Object.entries(report.counts).sort();
  const conflicts = report.races.filter((r) => r.existingId && (r.outcome === "updated" || r.outcome === "refused" || r.decision));
  const unresolved = report.refs.filter((r) => r.resolution === null).length;
  return (
    <div className="space-y-5">
      <div className="text-xs text-ink-3">Dry run of {report.generatedAt.slice(0, 16).replace("T", " ")} UTC. Nothing below has been written to the archive.</div>
      {report.blockers.length > 0 ? (
        <Notice tone="warn">
          <strong>Not ready to approve:</strong>
          <ul className="list-disc ml-5">{report.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
          {unresolved > 0 && <Link className="link" href={`/admin/import/${batch.id}?step=resolve`}>Go to “Match records” →</Link>}
        </Notice>
      ) : (
        <Notice tone="ok">The dry run is clean. Review the changes below, then approve.</Notice>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="What this import would do">
          <table className="agate text-sm">
            <thead><tr><th>Record type</th><th className="num">Created</th><th className="num">Updated</th><th className="num">Removed</th><th className="num">Skipped</th></tr></thead>
            <tbody>
              {types.map(([t, c]) => (
                <tr key={t}><td>{t.replace(/([a-z])([A-Z])/g, "$1 $2")}</td><td className="num">{c.created || ""}</td><td className="num">{c.updated || ""}</td><td className="num">{c.deleted || ""}</td><td className="num">{c.skipped || ""}</td></tr>
              ))}
              <tr className="font-bold"><td>Total</td><td className="num">{report.totals.created}</td><td className="num">{report.totals.updated}</td><td className="num">{report.totals.deleted}</td><td className="num">{report.totals.skipped}</td></tr>
            </tbody>
          </table>
          <p className="text-xs mt-2">
            Rows rejected (could not be read): <strong>{report.totals.rejected}</strong> ·
            {" "}{report.files.map((f) => `${f.filename}: ${f.rows} rows${f.rejected ? `, ${f.rejected} rejected` : ""}`).join(" · ")}
          </p>
        </Card>
        <Card title="Statistics impact">
          {!report.stats ? <p className="text-sm">Not calculated (the dry run did not complete).</p> : report.stats.status === "NOT_NEEDED" ? (
            <p className="text-sm">This import does not change any statistic.</p>
          ) : (
            <div className="text-sm space-y-2">
              <p>
                All statistics were recalculated inside the dry run and {report.stats.status === "SUCCEEDED" ? <strong className="text-ok">verified</strong> : <strong className="text-red">did not verify ({report.stats.discrepancies} discrepancies)</strong>}.
              </p>
              {report.stats.champions.length ? (
                <ul className="list-disc ml-5">
                  {report.stats.champions.map((c) => <li key={`${c.year}${c.championship}`}>{c.year} {c.championship.toLowerCase()} champion: {c.before ?? "none"} → <strong>{c.after ?? "none"}</strong></li>)}
                </ul>
              ) : <p>No championship changes hands.</p>}
              {report.changesPublished && <Notice tone="warn">This import changes races whose results are already public.</Notice>}
            </div>
          )}
        </Card>
      </div>

      <Card title={`Races (${report.races.length})`}>
        {report.races.length === 0 ? <p className="text-sm">No races in this import.</p> : (
          <AdminForm action={saveRaceDecisions.bind(null, batch.id)} submitLabel="Save race decisions and re-run dry run" compact>
            <table className="agate text-sm">
              <thead><tr><th>Race</th><th>Result</th><th>Entries</th><th>Changes</th><th>Existing race</th></tr></thead>
              <tbody>
                {report.races.map((r) => (
                  <tr key={r.key}>
                    <td className="align-top">
                      {r.existingId ? <Link className="link" href={`/admin/races/${r.existingId}`}>{r.label}</Link> : r.label}
                      {r.locked && <> <Pill tone="ink">locked season</Pill></>}
                      {r.wasPublished && <> <Pill>public</Pill></>}
                    </td>
                    <td className="align-top"><Pill tone={OUTCOME_TONE[r.outcome]}>{r.outcome}</Pill>{r.published && !r.wasPublished && <div className="text-xs text-ok">results published</div>}</td>
                    <td className="align-top text-xs whitespace-nowrap">{r.entries.created ? `+${r.entries.created} ` : ""}{r.entries.updated ? `~${r.entries.updated} ` : ""}{r.entries.deleted ? `−${r.entries.deleted}` : ""}</td>
                    <td className="align-top text-xs">
                      {r.changes > 0 ? (
                        <details open={!!r.existingId && r.outcome !== "created"}>
                          <summary className="cursor-pointer">{r.changes} change{r.changes === 1 ? "" : "s"}{r.existingId ? " — compare archive → import" : ""}</summary>
                          <ChangeList changes={r.details} />
                        </details>
                      ) : r.outcome === "identical" ? "already in the archive" : "—"}
                    </td>
                    <td className="align-top text-xs">
                      {r.existingId && (r.outcome !== "identical" || r.decision) ? (
                        <fieldset disabled={locked} className="space-y-0.5">
                          <legend className="sr-only">Decision for {r.label}</legend>
                          <label className="flex gap-1"><input type="radio" name={`race:${r.key}`} value="" defaultChecked={!r.decision} /> undecided</label>
                          <label className="flex gap-1"><input type="radio" name={`race:${r.key}`} value="update" defaultChecked={r.decision === "update"} /> update archive</label>
                          <label className="flex gap-1"><input type="radio" name={`race:${r.key}`} value="skip" defaultChecked={r.decision === "skip"} /> skip (keep archive)</label>
                        </fieldset>
                      ) : r.existingId ? "" : "new"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {conflicts.length > 1 && !locked && (
              <label className="flex gap-2 text-sm items-center">
                Apply to every existing race:
                <select name="all" className="field-input py-0.5! max-w-xs" defaultValue="">
                  <option value="">— as chosen above —</option>
                  <option value="update">update all</option>
                  <option value="skip">skip all</option>
                </select>
              </label>
            )}
          </AdminForm>
        )}
      </Card>

      {report.changes.length > 0 && (
        <Card title={`Other records (${report.changes.length})`}>
          <details>
            <summary className="cursor-pointer text-sm">Show people, teams, tracks, seasons, content and notes that would be added or changed</summary>
            <ChangeList changes={report.changes} />
          </details>
        </Card>
      )}

      <Card title={`Validation (${report.issues.length})`}>
        <IssueList issues={report.issues} level="error" />
        <IssueList issues={report.issues} level="warning" />
        <IssueList issues={report.issues} level="info" />
        {report.issues.length === 0 && <p className="text-sm">No problems found.</p>}
      </Card>

      {!locked && (
        <Card title="Publishing workflow">
          <AdminForm action={saveImportOptions.bind(null, batch.id)} submitLabel="Save options and re-run dry run" compact>
            <div className="grid gap-3 md:grid-cols-2 text-sm">
              <label className="block">Results
                <select name="results" defaultValue={options.results} className="field-input mt-1">
                  <option value="publish">Publish validated results (they count in statistics)</option>
                  <option value="draft">Save results as drafts (publish each race later)</option>
                </select>
              </label>
              <label className="block">Recaps, summaries and biographies
                <select name="content" defaultValue={options.content} className="field-input mt-1">
                  <option value="draft">Save as drafts for review</option>
                  <option value="publish">Publish (never replaces text already published)</option>
                </select>
              </label>
              <label className="block">Canon status of new records that do not state one
                <select name="defaultCanon" defaultValue={options.defaultCanon} className="field-input mt-1">
                  <option value="UNREVIEWED">Unreviewed (recommended: real-world data is not assumed to be Rewritten history)</option>
                  <option value="HISTORICAL">Historical</option>
                  <option value="ALTERED">Altered</option>
                  <option value="INVENTED">Invented</option>
                </select>
              </label>
              <label className="flex gap-2 items-start mt-5">
                <input type="checkbox" name="skipRejectedRows" defaultChecked={options.skipRejectedRows} />
                <span>Leave out rows that cannot be read (they are counted as rejected) instead of blocking the import</span>
              </label>
            </div>
          </AdminForm>
        </Card>
      )}

      {!locked && (
        <Card title="Approve">
          {!report.ok ? (
            <Notice tone="warn">Resolve the points listed under “Not ready to approve” above, then re-run the dry run. Nothing can be committed until the preview is clean.</Notice>
          ) : (
          <AdminForm action={approveImport.bind(null, batch.id)} submitLabel="Approve and commit import">
            <p className="text-sm">
              Approving runs the import again in one transaction, recalculates and verifies every statistic, and commits only if the result matches this preview.
              It is recorded in the change history and can be rolled back.
            </p>
            <label className="block">
              <span className="display text-xs font-semibold tracking-wider text-ink-3">Reason {report.needsReason ? <span className="text-red">(required: this import changes existing records)</span> : "(optional)"}</span>
              <input name="reason" className="field-input mt-1" placeholder="e.g. 1975 results from the official yearbook" />
            </label>
            <label className="flex gap-2 text-sm">
              <input type="checkbox" name="confirm" /> I have reviewed this preview and approve writing it to the archive.
            </label>
          </AdminForm>
          )}
          <div className="mt-3 flex gap-3">
            <ActionButton action={runAnalysis.bind(null, batch.id, "review")} label="Re-run dry run" variant="secondary" />
            <ActionButton action={cancelImport.bind(null, batch.id)} label="Cancel import" confirm="Cancel this import? Nothing has been written." variant="secondary" />
          </div>
        </Card>
      )}
    </div>
  );
}

// ───────────── step 4: result ─────────────

function DoneStep({ batch, report }: { batch: Batch; report: ImportReport | null }) {
  const stats = batch.statsDetail as { status?: string; summary?: Record<string, unknown>; champions?: { year: number; championship: string; before: string | null; after: string | null }[] } | null;
  if (batch.status === "ANALYZED" || batch.status === "UPLOADED") return <Notice>This import has not been committed yet. Continue with the preview.</Notice>;
  return (
    <div className="space-y-5">
      <Card title="Result">
        <table className="agate text-sm max-w-xl">
          <tbody>
            <tr><th className="text-left">Status</th><td><Pill tone={STATUS_TONE[batch.status]}>{STATUS_LABEL[batch.status]}</Pill></td></tr>
            {batch.approvedAt && <tr><th className="text-left">Approved</th><td>{batch.approvedAt.toISOString().slice(0, 16).replace("T", " ")} UTC by {batch.approvedBy?.name ?? "—"}</td></tr>}
            {batch.reason && <tr><th className="text-left">Reason</th><td>{batch.reason}</td></tr>}
            <tr><th className="text-left">Records created</th><td className="num">{batch.createdCount}</td></tr>
            <tr><th className="text-left">Records updated or removed</th><td className="num">{batch.updatedCount}</td></tr>
            <tr><th className="text-left">Skipped (already in the archive)</th><td className="num">{batch.skippedCount}</td></tr>
            <tr><th className="text-left">Rows rejected</th><td className="num">{batch.rejectedCount}</td></tr>
            <tr><th className="text-left">Validation</th><td>{batch.errorCount} errors · {batch.warningCount} warnings {report && <a className="link" href={`/admin/import/${batch.id}/report.csv`}>(report)</a>}</td></tr>
            <tr>
              <th className="text-left">Statistics</th>
              <td>
                {batch.statsStatus === "SUCCEEDED" ? <>Rebuilt and verified{stats?.summary ? ` (${String(stats.summary.statLines ?? "")} stat lines, ${String(stats.summary.records ?? "")} record-book lines)` : ""}</> : batch.statsStatus === "NOT_NEEDED" ? "No statistics affected" : batch.statsStatus ?? "—"}
              </td>
            </tr>
            {batch.changeSetId && <tr><th className="text-left">Change set</th><td><Link className="link" href={`/admin/history/${batch.changeSetId}`}>View every change</Link></td></tr>}
            {batch.rollbackChangeSetId && <tr><th className="text-left">Rolled back</th><td>{batch.rolledBackAt?.toISOString().slice(0, 16).replace("T", " ")} UTC — <Link className="link" href={`/admin/history/${batch.rollbackChangeSetId}`}>rollback change set</Link></td></tr>}
          </tbody>
        </table>
        {stats?.champions && stats.champions.length > 0 && (
          <ul className="list-disc ml-5 text-sm mt-3">{stats.champions.map((c) => <li key={`${c.year}${c.championship}`}>{c.year} {c.championship.toLowerCase()} champion: {c.before ?? "none"} → {c.after ?? "none"}</li>)}</ul>
        )}
      </Card>
      {batch.status === "COMMITTED" && (
        <Card title="Roll back this import">
          <AdminForm action={rollbackImport.bind(null, batch.id)} submitLabel="Roll back import">
            <p className="text-sm">
              Removes everything this import created and restores everything it changed, then recalculates statistics. Refused if later changes
              depend on these records (roll those back first).
            </p>
            <label className="block">
              <span className="display text-xs font-semibold tracking-wider text-ink-3">Reason (required)</span>
              <input name="reason" className="field-input mt-1" />
            </label>
          </AdminForm>
        </Card>
      )}
      {batch.status === "FAILED" && (
        <Notice>
          Nothing was written. Fix the problem (re-run the dry run, change decisions or upload corrected files) and approve again from the{" "}
          <Link className="link" href={`/admin/import/${batch.id}?step=review`}>preview</Link>.
        </Notice>
      )}
    </div>
  );
}
