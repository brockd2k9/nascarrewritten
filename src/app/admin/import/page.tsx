import Link from "next/link";
import { AdminForm } from "@/components/admin/AdminForm";
import { Card, EmptyRow, PageHeader, Pill } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { IMPORT_TYPES } from "@/import/registry";
import { uploadImport } from "./actions";
import { STATUS_TONE } from "./status";

export const metadata = { title: "Import Historical Data" };

export default async function ImportPage() {
  const batches = await db.importBatch.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { createdBy: { select: { name: true } }, files: { select: { filename: true } } },
  });
  const groups = [...new Set(IMPORT_TYPES.map((t) => t.group))];
  return (
    <>
      <PageHeader title="Import Historical Data" kicker="Archive" />
      <p className="text-sm text-ink-3 mb-5 max-w-3xl">
        Upload CSV or JSON files. Nothing is written until you have reviewed a full dry run and approved it: every import is
        matched against the archive, validated, previewed, and committed as one recorded change that can be rolled back.
      </p>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <Card title="New import">
          <AdminForm action={uploadImport} submitLabel="Upload and continue">
            <label className="block">
              <span className="display text-xs font-semibold tracking-wider text-ink-3">Files</span>
              <input name="files" type="file" multiple accept=".csv,.tsv,.txt,.json,text/csv,application/json" className="field-input mt-1" required />
              <span className="text-xs text-ink-3">Several files make one import — e.g. a season&apos;s schedule, results, cautions and lap leaders.</span>
            </label>
            <label className="block">
              <span className="display text-xs font-semibold tracking-wider text-ink-3">What the files contain</span>
              <select name="type" className="field-input mt-1" defaultValue="auto">
                <option value="auto">Detect from each file name (e.g. 1975-results.csv)</option>
                {IMPORT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="display text-xs font-semibold tracking-wider text-ink-3">Label (optional)</span>
              <input name="label" className="field-input mt-1" placeholder="e.g. 1975 season from the yearbook" />
            </label>
          </AdminForm>
        </Card>

        <Card title="Templates">
          <p className="text-xs text-ink-3 mb-3">Each template lists every accepted column with example values. Column names are matched loosely, and you can map them yourself after uploading.</p>
          {groups.map((g) => (
            <div key={g} className="mb-3">
              <div className="display text-xs font-semibold tracking-wider text-ink-3 border-b border-rule mb-1">{g}</div>
              <ul className="space-y-1">
                {IMPORT_TYPES.filter((t) => t.group === g).map((t) => (
                  <li key={t.id} className="text-sm">
                    <details>
                      <summary className="cursor-pointer">
                        <strong>{t.label}</strong>{" "}
                        <span className="text-xs">
                          {t.id !== "season" && <a className="link" href={`/admin/import/templates/${t.id}.csv`}>CSV</a>}
                          {t.id !== "season" && " · "}
                          <a className="link" href={`/admin/import/templates/${t.id}.json`}>JSON</a>
                        </span>
                      </summary>
                      <p className="text-xs text-ink-3 my-1">{t.description}</p>
                      {t.fields.length > 0 && (
                        <table className="agate text-xs">
                          <thead><tr><th>Column</th><th>Also accepted</th><th>Notes</th></tr></thead>
                          <tbody>
                            {t.fields.map((f) => (
                              <tr key={f.key}>
                                <td className="whitespace-nowrap">{f.label}{f.required && <span className="text-red"> *</span>}</td>
                                <td className="text-ink-3">{[f.key, ...(f.synonyms ?? [])].join(", ")}</td>
                                <td>{f.help ?? ""}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </details>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Card>
      </div>

      <h2 className="display text-xl font-bold mt-8 mb-2 border-b-2 border-ink">Import history</h2>
      <table className="agate">
        <thead>
          <tr><th>Date (UTC)</th><th>Import</th><th>Type</th><th>Status</th><th className="num">Created</th><th className="num">Updated</th><th className="num">Skipped</th><th className="num">Rejected</th><th>Validation</th><th>Statistics</th><th>By</th><th></th></tr>
        </thead>
        <tbody>
          {batches.length === 0 && <EmptyRow cols={12}>No imports yet.</EmptyRow>}
          {batches.map((b) => (
            <tr key={b.id}>
              <td className="whitespace-nowrap text-xs text-ink-3">{b.createdAt.toISOString().slice(0, 16).replace("T", " ")}</td>
              <td>
                <Link className="link" href={`/admin/import/${b.id}`}>{b.label}</Link>
                <div className="text-xs text-ink-3">{b.files.map((f) => f.filename).join(", ")}</div>
              </td>
              <td className="text-xs">{b.type}</td>
              <td><Pill tone={STATUS_TONE[b.status]}>{b.status.replace("_", " ").toLowerCase()}</Pill></td>
              <td className="num">{b.createdCount}</td>
              <td className="num">{b.updatedCount}</td>
              <td className="num">{b.skippedCount}</td>
              <td className="num">{b.rejectedCount}</td>
              <td className="text-xs whitespace-nowrap">{b.analyzedAt ? <>{b.errorCount} errors · {b.warningCount} warnings</> : "—"}</td>
              <td className="text-xs">{b.statsStatus ? b.statsStatus.replace("_", " ").toLowerCase() : "—"}</td>
              <td className="text-xs">{b.createdBy?.name ?? "—"}</td>
              <td className="text-xs">{b.report ? <a className="link" href={`/admin/import/${b.id}/report.csv`}>Report</a> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
