import "server-only";
import { canonIssuesForImport } from "@/canon/import-check";
import { baselinePublishedContent } from "@/editorial/stale";
import type { Prisma } from "@/generated/prisma/client";
import { db, type Db, type Tx } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import { REBUILD_TX_OPTIONS, rebuildStats, verifyStats } from "@/stats/db";
import { audited, translatePrismaError, type Actor } from "@/domain/audit";
import { applyPlan, checkStandings, type ApplyResult, type ChangeView, type Counts, type RaceOutcome } from "./apply";
import type { Bundle, ImportIssue } from "./bundle";
import { parseCsv } from "./csv";
import { loadWorld } from "./load-world";
import { matchPerson, matchTeam, type Candidate } from "./match";
import { buildPlan, DEFAULT_OPTIONS, emptyDecisions, personRefKey, teamRefKey, type Decisions, type ImportOptions, type Plan, type RefDecision, type RefKind } from "./plan";
import { applyMapping, autoMap, bundleFromJson, IMPORT_TYPE_BY_ID, mergeBundles, tableFromJson, type TableSource } from "./registry";

/**
 * The life of an import batch:
 *   upload → (map columns) → analyse (plan + dry run, rolled back) →
 *   decisions → analyse again → approve (reason if history changes) →
 *   commit (one ChangeSet, statistics rebuilt and verified in the same
 *   transaction) → optionally roll back.
 * Nothing reaches the archive before an administrator approves.
 */

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export interface UploadedFile {
  filename: string;
  type: string;
  content: string;
}

export interface RefView {
  key: string;
  kind: RefKind;
  written: string;
  status: string;
  message: string | null;
  candidates: Candidate[];
  incomingDuplicates: Candidate[];
  occurrences: number;
  years: number[];
  roles: string[];
  declared: boolean;
  suggested: RefDecision | null;
  decision: RefDecision | null;
  resolution: RefDecision | null;
  parentKey: string | null;
  notes: string[];
}

export interface ImportReport {
  generatedAt: string;
  ok: boolean;
  /** Why the import cannot be approved yet. */
  blockers: string[];
  files: { id: string; filename: string; type: string; rows: number; rejected: number }[];
  issues: ImportIssue[];
  refs: RefView[];
  races: RaceOutcome[];
  seasons: { year: number; existing: boolean; locked: boolean }[];
  counts: Record<string, Counts>;
  totals: Counts & { rejected: number };
  changes: ChangeView[];
  needsReason: boolean;
  changesPublished: boolean;
  stats: { status: "NOT_NEEDED" | "SUCCEEDED" | "FAILED"; discrepancies: number; champions: { year: number; championship: string; before: string | null; after: string | null }[]; summary?: unknown } | null;
  error?: string;
}

// ───────────── files → bundle ─────────────

function fileTable(f: { filename: string; format: string; content: string }): TableSource {
  if (f.format === "JSON") return tableFromJson(JSON.parse(f.content));
  const t = parseCsv(f.content);
  return { headers: t.headers, rows: t.rows };
}

export function formatOf(filename: string, content: string): "CSV" | "JSON" {
  if (/\.json$/i.test(filename)) return "JSON";
  if (/\.(csv|tsv|txt)$/i.test(filename)) return "CSV";
  return /^\s*[[{]/.test(content) ? "JSON" : "CSV";
}

/** Guess a file's import type from its name ("1975-results.csv" → results). */
/** A JSON object (not a row array) with bundle sections is a full-season / multi-section file. */
export function isSeasonBundle(content: string): boolean {
  const t = content.trimStart();
  if (!t.startsWith("{")) return false;
  try {
    const v = JSON.parse(t) as Record<string, unknown>;
    return ["races", "seasons", "season", "people", "pointsSystems"].some((k) => k in v) && !Array.isArray(v.rows);
  } catch {
    return false;
  }
}

export function guessType(filename: string, fallback: string): string {
  const n = filename.toLowerCase().replace(/[-_ ]+/g, "_");
  const order = ["red_flags", "lap_leaders", "fastest_laps", "qualifying", "results", "schedule", "cautions", "weather", "drivers", "teams", "tracks", "manufacturers", "seasons", "standings", "adjustments", "content", "divergence"];
  for (const id of order) if (n.includes(id) || n.includes(id.replace(/s$/, ""))) return id;
  if (n.includes("people") || n.includes("bios")) return "drivers";
  if (n.includes("leaders")) return "lap_leaders";
  if (n.includes("recap")) return "content";
  return fallback;
}

export function buildBundle(files: { id: string; filename: string; format: string; type: string; content: string; mapping: unknown }[]) {
  const parts: Bundle[] = [];
  const issues: ImportIssue[] = [];
  const perFile: ImportReport["files"] = [];
  for (const f of files) {
    const def = IMPORT_TYPE_BY_ID.get(f.type);
    const fileIssues: ImportIssue[] = [];
    let rows = 0;
    try {
      if (!def) throw new Error(`Unknown import type "${f.type}".`);
      if (f.type === "season") {
        if (f.format !== "JSON") throw new Error("A full-season import is a JSON file (see the template).");
        const r = bundleFromJson(JSON.parse(f.content), f.filename);
        parts.push(r.bundle);
        fileIssues.push(...r.issues);
        rows = r.bundle.races.length + r.bundle.people.length + r.bundle.teams.length + r.bundle.tracks.length;
      } else {
        const t = fileTable(f);
        const mapping = (f.mapping as Record<string, string> | null) ?? autoMap(def, t.headers);
        for (const req of def.fields.filter((x) => x.required)) if (!Object.values(mapping).includes(req.key)) fileIssues.push({ level: "error", code: "UNMAPPED_REQUIRED", message: `No column is mapped to "${req.label}", which is required.`, origin: { file: f.filename, row: null } });
        const mapped = applyMapping(t.headers, t.rows, mapping);
        rows = mapped.length;
        if (!fileIssues.length) {
          const r = def.toBundle!(mapped, f.filename);
          parts.push(r.bundle);
          fileIssues.push(...r.issues);
        }
      }
    } catch (e) {
      fileIssues.push({ level: "error", code: "UNREADABLE_FILE", message: `${f.filename}: ${e instanceof Error ? e.message : String(e)}`, origin: { file: f.filename, row: null } });
    }
    const rejected = new Set(fileIssues.filter((i) => i.level === "error" && i.origin?.row).map((i) => i.origin!.row)).size;
    perFile.push({ id: f.id, filename: f.filename, type: f.type, rows, rejected });
    issues.push(...fileIssues);
  }
  return { bundle: mergeBundles(parts), issues, files: perFile };
}

// ───────────── batches ─────────────

export async function createBatch(actor: Actor, input: { type: string; label?: string | null; files: UploadedFile[] }) {
  if (!input.files.length) throw new DomainError("Choose at least one file.");
  for (const f of input.files) {
    if (f.content.length > MAX_FILE_BYTES) throw new DomainError(`${f.filename} is larger than 10 MB.`);
    if (!f.content.trim()) throw new DomainError(`${f.filename} is empty.`);
  }
  const prepared = input.files.map((f, i) => {
    const format = formatOf(f.filename, f.content);
    const auto = input.type === "auto" || input.type === "mixed";
    const type = !auto ? input.type : format === "JSON" && isSeasonBundle(f.content) ? "season" : guessType(f.filename, "results");
    let columns: string[] | null = null;
    let mapping: Record<string, string> | null = null;
    let rowCount = 0;
    if (type !== "season") {
      try {
        const t = fileTable({ filename: f.filename, format, content: f.content });
        columns = t.headers;
        mapping = autoMap(IMPORT_TYPE_BY_ID.get(type)!, t.headers);
        rowCount = t.rows.length;
      } catch (e) {
        throw new DomainError(`${f.filename} could not be read: ${e instanceof Error ? e.message : String(e)}`);
      }
    } else {
      try {
        JSON.parse(f.content);
      } catch (e) {
        throw new DomainError(`${f.filename} is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return { filename: f.filename.slice(0, 200), format, type, content: f.content, columns: columns ?? undefined, mapping: mapping ?? undefined, rowCount, sortOrder: i };
  });
  const types = [...new Set(prepared.map((p) => p.type))];
  const batch = await db.importBatch.create({
    data: {
      createdById: actor.id,
      type: types.length === 1 ? types[0]! : "mixed",
      label: (input.label?.trim() || prepared.map((p) => p.filename).join(", ")).slice(0, 200),
      options: DEFAULT_OPTIONS as unknown as Prisma.InputJsonValue,
      decisions: emptyDecisions() as unknown as Prisma.InputJsonValue,
      files: { create: prepared as Prisma.ImportFileCreateWithoutBatchInput[] },
    },
  });
  return batch;
}

async function editable(batchId: string) {
  const b = await db.importBatch.findUnique({ where: { id: batchId }, include: { files: { orderBy: { sortOrder: "asc" } } } });
  if (!b) throw new DomainError("Import not found.");
  if (!["UPLOADED", "ANALYZED", "FAILED"].includes(b.status)) throw new DomainError(`This import is ${b.status.toLowerCase().replace("_", " ")} and can no longer be changed.`);
  return b;
}

export async function updateFile(batchId: string, fileId: string, input: { type?: string; mapping?: Record<string, string> }) {
  const b = await editable(batchId);
  const f = b.files.find((x) => x.id === fileId);
  if (!f) throw new DomainError("File not found.");
  const data: Prisma.ImportFileUpdateInput = {};
  if (input.type && input.type !== f.type) {
    const def = IMPORT_TYPE_BY_ID.get(input.type);
    if (!def) throw new DomainError("Unknown import type.");
    data.type = input.type;
    if (input.type !== "season") {
      const t = fileTable(f);
      data.columns = t.headers;
      data.mapping = autoMap(def, t.headers);
      data.rowCount = t.rows.length;
    }
  } else if (input.mapping) {
    const def = IMPORT_TYPE_BY_ID.get(f.type)!;
    const keys = new Set(def.fields.map((x) => x.key));
    const used = new Set<string>();
    for (const [h, k] of Object.entries(input.mapping)) {
      if (!k) continue;
      if (!keys.has(k)) throw new DomainError(`"${k}" is not a field of this import type.`);
      if (used.has(k)) throw new DomainError(`Two columns are mapped to "${def.fields.find((x) => x.key === k)?.label}".`);
      used.add(k);
      void h;
    }
    data.mapping = input.mapping;
  }
  await db.importFile.update({ where: { id: fileId }, data });
  await db.importBatch.update({ where: { id: batchId }, data: { status: "UPLOADED" } });
}

export async function saveOptions(batchId: string, options: ImportOptions) {
  await editable(batchId);
  await db.importBatch.update({ where: { id: batchId }, data: { options: options as unknown as Prisma.InputJsonValue, status: "UPLOADED" } });
}

export async function saveDecisions(batchId: string, patch: { refs?: Record<string, RefDecision | null>; races?: Record<string, "skip" | "update" | null> }) {
  const b = await editable(batchId);
  const d = { ...emptyDecisions(), ...(b.decisions as unknown as Decisions) };
  for (const [k, v] of Object.entries(patch.refs ?? {})) {
    if (v) d.refs[k] = v;
    else delete d.refs[k];
  }
  for (const [k, v] of Object.entries(patch.races ?? {})) {
    if (v) d.races[k] = v;
    else delete d.races[k];
  }
  await db.importBatch.update({ where: { id: batchId }, data: { decisions: d as unknown as Prisma.InputJsonValue, status: "UPLOADED" } });
}

export async function cancelBatch(batchId: string) {
  const b = await editable(batchId);
  await db.importBatch.update({ where: { id: b.id }, data: { status: "CANCELLED" } });
}

// ───────────── analysis (plan + dry run) ─────────────

class DryRunRollback extends Error {
  constructor(public result: unknown) {
    super("dry run");
  }
}

async function champions(client: Tx) {
  const rows = await client.standingsRow.findMany({ where: { isFinal: true, position: 1, seasonId: { in: (await client.season.findMany({ where: { series: { isPremier: true } }, select: { id: true } })).map((s) => s.id) } }, select: { seasonId: true, championship: true, driverId: true, teamId: true, carNumber: true } });
  const seasons = new Map((await client.season.findMany({ select: { id: true, year: true } })).map((s) => [s.id, s.year]));
  const people = new Map((await client.person.findMany({ where: { id: { in: rows.map((r) => r.driverId).filter((x): x is string => !!x) } } })).map((p) => [p.id, `${p.firstName} ${p.lastName}`]));
  const teams = new Map((await client.team.findMany({ where: { id: { in: rows.map((r) => r.teamId).filter((x): x is string => !!x) } } })).map((t) => [t.id, t.name]));
  const out = new Map<string, string>();
  for (const r of rows) {
    const k = `${seasons.get(r.seasonId)}|${r.championship}`;
    const who = r.championship === "DRIVER" ? people.get(r.driverId ?? "") ?? "?" : `${teams.get(r.teamId ?? "") ?? "?"} #${r.carNumber ?? "?"}`;
    out.set(k, out.has(k) ? `${out.get(k)} / ${who}` : who);
  }
  return out;
}

interface Prepared {
  plan: Plan;
  bundle: Bundle;
  world: Awaited<ReturnType<typeof loadWorld>>;
  options: ImportOptions;
  decisions: Decisions;
  convIssues: ImportIssue[];
  files: ImportReport["files"];
}

async function prepare(batchId: string, client: Db | Tx = db): Promise<Prepared> {
  const b = await client.importBatch.findUniqueOrThrow({ where: { id: batchId }, include: { files: { orderBy: { sortOrder: "asc" } } } });
  const { bundle, issues, files } = buildBundle(b.files);
  const options = { ...DEFAULT_OPTIONS, ...(b.options as unknown as ImportOptions) };
  const decisions = { ...emptyDecisions(), ...(b.decisions as unknown as Decisions) };
  const world = await loadWorld(client);
  const plan = buildPlan(bundle, world, decisions, options);
  return { plan, bundle, world, options, decisions, convIssues: issues, files };
}

function refViews(plan: Plan): RefView[] {
  return plan.refs.map((r) => ({
    key: r.key,
    kind: r.kind,
    written: r.written,
    status: r.match.status,
    message: r.match.message ?? null,
    candidates: r.match.candidates.slice(0, 8),
    incomingDuplicates: r.incomingDuplicates,
    occurrences: r.occurrences,
    years: r.years,
    roles: r.roles,
    declared: r.declared,
    suggested: r.suggested,
    decision: r.decision,
    resolution: r.resolution,
    parentKey: r.parentKey,
    notes: r.notes,
  }));
}

const CAP = 4000;

function assemble(p: Prepared, res: (ApplyResult & { extraIssues?: ImportIssue[] }) | null, stats: ImportReport["stats"], error?: string): ImportReport {
  const rowIssues = p.convIssues;
  const skipRejected = p.options.skipRejectedRows;
  const conv = rowIssues.map((i) => (skipRejected && i.level === "error" && i.origin?.row ? { ...i, level: "warning" as const, message: `Row left out: ${i.message}` } : i));
  const issues = [...conv, ...p.plan.issues, ...(res?.issues ?? []), ...(res?.extraIssues ?? [])];
  // De-duplicate identical messages (plan and dry run can both report a problem).
  const seen = new Set<string>();
  const unique = issues.filter((i) => {
    const k = `${i.level}|${i.message}|${i.origin?.file ?? ""}|${i.origin?.row ?? ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const rejected = p.files.reduce((s, f) => s + f.rejected, 0);
  const blockers: string[] = [];
  const errors = unique.filter((i) => i.level === "error");
  if (errors.length) blockers.push(`${errors.length} error${errors.length === 1 ? "" : "s"} must be fixed (correct the files and upload again, or change decisions).`);
  if (p.plan.unresolved) blockers.push(`${p.plan.unresolved} reference${p.plan.unresolved === 1 ? "" : "s"} need${p.plan.unresolved === 1 ? "s" : ""} a decision (Resolve step).`);
  const undecided = res?.races.filter((r) => r.needsDecision) ?? [];
  if (undecided.length) blockers.push(`${undecided.length} existing race${undecided.length === 1 ? " differs" : "s differ"} from the import: choose skip or update for each.`);
  if (error) blockers.push(error);
  if (res && !blockers.length && res.totals.created + res.totals.updated + res.totals.deleted === 0) blockers.push("Nothing would change: everything in these files is already in the archive.");
  return {
    generatedAt: new Date().toISOString(),
    ok: blockers.length === 0,
    blockers,
    files: p.files,
    issues: unique.slice(0, CAP),
    refs: refViews(p.plan),
    races: (res?.races ?? []).map((r) => ({ ...r, details: r.details.slice(0, 400) })),
    seasons: p.plan.seasons.map((s) => ({ year: s.year, existing: !!s.existingId, locked: s.locked })),
    counts: res?.counts ?? {},
    totals: { ...(res?.totals ?? { created: 0, updated: 0, deleted: 0, skipped: 0 }), rejected },
    changes: (res?.changes ?? []).filter((c) => !c.group).slice(0, CAP),
    needsReason: !!res?.updatesExisting,
    changesPublished: !!res?.changesPublished,
    stats,
    error,
  };
}

/** Plan and dry-run the import. Nothing is written to the archive: the transaction is always rolled back. */
export async function analyzeBatch(actor: Actor, batchId: string): Promise<ImportReport> {
  await editable(batchId);
  const p = await prepare(batchId);
  let report: ImportReport;
  try {
    await db.$transaction(async (tx) => {
      const before = await champions(tx);
      const res = await applyPlan({ tx, plan: p.plan, bundle: p.bundle, world: p.world, options: p.options, actorId: actor.id, log: null });
      let stats: ImportReport["stats"] = { status: "NOT_NEEDED", discrepancies: 0, champions: [] };
      const extra: ImportIssue[] = [];
      if (res.affectsStats) {
        const summary = await rebuildStats(tx, `Import dry run ${batchId}`);
        const v = await verifyStats(tx as unknown as Db);
        const after = await champions(tx);
        const changes = [...new Set([...before.keys(), ...after.keys()])]
          .filter((k) => before.get(k) !== after.get(k))
          .map((k) => ({ year: Number(k.split("|")[0]), championship: k.split("|")[1]!, before: before.get(k) ?? null, after: after.get(k) ?? null }));
        stats = { status: v.discrepancies.length ? "FAILED" : "SUCCEEDED", discrepancies: v.discrepancies.length, champions: changes, summary };
        if (v.discrepancies.length) extra.push({ level: "error", code: "STATS_VERIFY", message: `Statistics would not verify after this import (${v.discrepancies.length} discrepancies).` });
        for (const c of changes) extra.push({ level: "warning", code: "CHAMPION_CHANGE", message: `The ${c.year} ${c.championship.toLowerCase()} champion would change from ${c.before ?? "none"} to ${c.after ?? "none"}.` });
        extra.push(...(await canonIssuesForImport(tx, p.plan.seasons.map((s) => s.year))));
      }
      extra.push(...(await checkStandings(tx, res.claims, standingsResolver(p, res.resolveRef))));
      throw new DryRunRollback(assemble(p, { ...res, extraIssues: extra }, stats));
    }, REBUILD_TX_OPTIONS);
    throw new Error("unreachable");
  } catch (e) {
    if (e instanceof DryRunRollback) report = e.result as ImportReport;
    else {
      const t = translatePrismaError(e);
      report = assemble(p, null, null, `The dry run failed: ${t instanceof Error ? t.message : String(t)}`);
    }
  }
  const errorCount = report.issues.filter((i) => i.level === "error").length;
  await db.importBatch.update({
    where: { id: batchId },
    data: {
      status: "ANALYZED",
      report: report as unknown as Prisma.InputJsonValue,
      analyzedAt: new Date(),
      errorCount,
      warningCount: report.issues.filter((i) => i.level === "warning").length,
      createdCount: report.totals.created,
      updatedCount: report.totals.updated + report.totals.deleted,
      skippedCount: report.totals.skipped,
      rejectedCount: report.totals.rejected,
      error: null,
    },
  });
  return report;
}

/** Standings lines name people and teams: use this import's resolution, else an exact archive match. */
function standingsResolver(p: Prepared, resolveRef: (key: string) => Promise<string | null>) {
  return async (kind: "person" | "team", written: string) => {
    const key = kind === "person" ? personRefKey(written) : teamRefKey(written);
    const viaImport = await resolveRef(key);
    if (viaImport) return viaImport;
    const m = kind === "person" ? matchPerson(written, p.world.people) : matchTeam(written, p.world.teams);
    return m.autoId;
  };
}

// ───────────── approval and commit ─────────────

class ImportAbort extends DomainError {}

export async function approveBatch(actor: Actor, batchId: string, input: { reason: string | null; confirm: boolean }) {
  const b = await editable(batchId);
  if (!input.confirm) throw new DomainError("Tick the confirmation to approve this import.", { confirm: ["Required"] });
  if (b.status !== "ANALYZED" || !b.report) throw new DomainError("Run the dry run (Review step) before approving.");
  const preview = b.report as unknown as ImportReport;
  if (!preview.ok) throw new DomainError(`This import cannot be approved yet:\n• ${preview.blockers.join("\n• ")}`);
  if (preview.needsReason && !input.reason?.trim()) throw new DomainError("This import changes records already in the archive. Give a reason (it is kept with the change history).", { reason: ["Required"] });
  await db.importBatch.update({ where: { id: batchId }, data: { approvedAt: new Date(), approvedById: actor.id, reason: input.reason?.trim() || null } });

  let result: (ApplyResult & { claims: unknown }) | null = null;
  let statsInfo: ImportReport["stats"] = { status: "NOT_NEEDED", discrepancies: 0, champions: [] };
  let changeSetId: string | null = null;
  try {
    await audited(
      actor,
      `Import: ${b.label}`,
      async (tx, log) => {
        changeSetId = log.changeSetId;
        const p = await prepare(batchId, tx);
        const res = await applyPlan({ tx, plan: p.plan, bundle: p.bundle, world: p.world, options: p.options, actorId: actor.id, log });
        result = res;
        const errors = [...p.plan.issues, ...res.issues].filter((i) => i.level === "error");
        const conv = p.convIssues.filter((i) => i.level === "error" && !(p.options.skipRejectedRows && i.origin?.row));
        if (errors.length || conv.length) throw new ImportAbort(`The import was not committed: ${[...conv, ...errors].length} error(s):\n• ${[...conv, ...errors].slice(0, 10).map((i) => i.message).join("\n• ")}`);
        if (p.plan.unresolved) throw new ImportAbort("The import was not committed: some references are unresolved.");
        if (res.races.some((r) => r.needsDecision)) throw new ImportAbort("The import was not committed: an existing race differs from the import and has no skip/update decision.");
        const t = res.totals;
        const pt = preview.totals;
        if (t.created !== pt.created || t.updated !== pt.updated || t.deleted !== pt.deleted) {
          throw new ImportAbort(`The archive changed since the preview (preview: ${pt.created} created, ${pt.updated} updated, ${pt.deleted} removed; now: ${t.created}, ${t.updated}, ${t.deleted}). Nothing was written. Run the dry run again and review it.`);
        }
      },
      {
        reason: input.reason?.trim() || `Approved import ${b.label}`,
        keepEmpty: true,
        rebuildStats: async () => !!(result as ApplyResult | null)?.affectsStats,
        afterRebuild: async (tx, changeSetId) => {
          // Text this import published gets a fact baseline; text that fails the check is flagged for review.
          await baselinePublishedContent(tx, changeSetId);
          if (!(result as ApplyResult | null)?.affectsStats) return;
          const v = await verifyStats(tx as unknown as Db);
          if (v.discrepancies.length) {
            statsInfo = { status: "FAILED", discrepancies: v.discrepancies.length, champions: [] };
            throw new ImportAbort(`Statistics did not verify after the import (${v.discrepancies.length} discrepancies). Nothing was written.`);
          }
          const last = await tx.statsRun.findFirst({ orderBy: { startedAt: "desc" } });
          statsInfo = { status: "SUCCEEDED", discrepancies: 0, champions: preview.stats?.champions ?? [], summary: last?.summary };
        },
      },
    );
  } catch (e) {
    const t = translatePrismaError(e);
    const message = t instanceof Error ? t.message : String(t);
    await db.importBatch.update({
      where: { id: batchId },
      data: { status: "FAILED", error: message.slice(0, 4000), statsStatus: statsInfo?.status === "FAILED" ? "FAILED" : "NOT_RUN", statsDetail: statsInfo as unknown as Prisma.InputJsonValue },
    });
    throw new DomainError(message);
  }
  const r = result as unknown as ApplyResult;
  await db.importBatch.update({
    where: { id: batchId },
    data: {
      status: "COMMITTED",
      committedAt: new Date(),
      changeSetId,
      createdCount: r.totals.created,
      updatedCount: r.totals.updated + r.totals.deleted,
      skippedCount: r.totals.skipped,
      statsStatus: statsInfo?.status ?? "NOT_NEEDED",
      statsDetail: statsInfo as unknown as Prisma.InputJsonValue,
      error: null,
    },
  });
  return { changeSetId, totals: r.totals };
}

export async function rollbackBatch(actor: Actor, batchId: string, reason: string) {
  const b = await db.importBatch.findUnique({ where: { id: batchId } });
  if (!b) throw new DomainError("Import not found.");
  if (b.status !== "COMMITTED" || !b.changeSetId) throw new DomainError("Only a committed import can be rolled back.");
  const { revertChangeSet } = await import("./rollback");
  const r = await revertChangeSet(actor, b.changeSetId, reason);
  await db.importBatch.update({ where: { id: batchId }, data: { status: "ROLLED_BACK", rollbackChangeSetId: r.changeSetId, rolledBackAt: new Date() } });
  return r;
}

/** Error report: every issue of the last analysis as CSV rows. */
export function reportCsvRows(report: ImportReport): string[][] {
  return report.issues.map((i) => [i.level, i.code, i.origin?.file ?? "", i.origin?.row ? String(i.origin.row) : i.origin?.path ?? "", i.subject ?? "", i.message]);
}
