import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { Card, Notice, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import type { ImportReport } from "@/historical/service";
import { FIELD_LABEL, HISTORICAL_FIELDS } from "@/historical/parse";
import { approveHistoricalAction, rejectHistoricalAction } from "../actions";

export const metadata = { title: "Real-Life Import" };

export default async function HistoricalImportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const imp = await db.historicalImport.findUnique({ where: { id } });
  if (!imp) notFound();
  const report = imp.report as unknown as ImportReport;
  const c = report.counts;
  const open = imp.status === "PREVIEWED";
  return (
    <>
      <PageHeader title={imp.fileName} kicker="Real-life reference import" back={{ href: "/admin/historical", label: "Real-life reference data" }} actions={<Pill tone={imp.status === "APPROVED" ? "ok" : imp.status === "REJECTED" ? "bad" : "warn"}>{imp.status.toLowerCase()}</Pill>} />
      <SavedNotice saved={saved} />
      <div className="mb-4 max-w-4xl space-y-2">
        {report.errors.map((e) => <Notice key={e} tone="warn">{e}</Notice>)}
        <Notice>
          {c.rows} rows: {c.valid} valid ({c.matched} matched to a driver, {c.unmatched} unmatched), {c.invalid} with errors (not imported), {c.unverified} not verified (kept
          for research, never shown publicly).
        </Notice>
      </div>
      {open && (
        <Card title="Approval">
          <p className="mb-2 text-sm text-ink-2">
            Approving makes the valid lines available to the public comparison when their confidence is Verified or Single source. Rows with errors are not imported.
            Unmatched lines stay unmatched.
          </p>
          <div className="flex gap-2">
            <ActionButton action={approveHistoricalAction.bind(null, imp.id)} label="Approve import" variant="primary" confirm={`Approve ${c.valid} lines as real-life reference figures?`} />
            <ActionButton action={rejectHistoricalAction.bind(null, imp.id)} label="Reject" confirm="Reject this import? Its lines are kept, marked rejected." />
          </div>
        </Card>
      )}
      <div className="mt-6">
        <Card title="Preview">
          <div className="overflow-x-auto">
            <table className="agate">
              <thead>
                <tr><th className="r">Row</th><th>Driver</th><th>Match</th><th>Series</th><th>Year</th>{HISTORICAL_FIELDS.map((f) => <th key={f} className="r">{FIELD_LABEL[f]}</th>)}<th>Source</th><th>Confidence</th><th>Checks</th></tr>
              </thead>
              <tbody>
                {report.lines.map((l) => (
                  <tr key={l.row} className={l.errors.length ? "bg-red/5" : ""}>
                    <td className="r">{l.row}</td>
                    <td>{l.driverName}</td>
                    <td className="text-xs">{l.personName ?? <span className="text-warn">unmatched</span>}</td>
                    <td className="text-xs">{l.seriesInput}</td>
                    <td>{l.year ?? "career"}</td>
                    {HISTORICAL_FIELDS.map((f) => <td key={f} className="r">{l.values[f] ?? <span className="text-ink-3">—</span>}</td>)}
                    <td className="text-xs">{l.sourceUrl ? <a className="link" href={l.sourceUrl} rel="noreferrer" target="_blank">{l.sourceTitle}</a> : l.sourceTitle}{l.lastVerifiedAt && <div className="text-ink-3">verified {l.lastVerifiedAt}</div>}</td>
                    <td className="text-xs">{l.confidence.toLowerCase().replace("_", " ")}</td>
                    <td className="text-xs">
                      {l.errors.map((e) => <div key={e} className="text-red">✗ {e}</div>)}
                      {l.warnings.map((w) => <div key={w} className="text-warn">! {w}</div>)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
