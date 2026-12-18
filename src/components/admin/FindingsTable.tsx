import { approveExceptionAction } from "@/app/admin/canon/actions";
import type { Finding } from "@/canon/continuity";
import { RULES } from "@/canon/continuity";
import { AdminForm } from "./AdminForm";
import { LevelPill, RefLinks } from "./canon";
import { Hidden, Select, TextArea } from "./fields";
import { Pill } from "./ui";

/** Continuity findings with an exception form per finding. Server component. */
export function FindingsTable({
  findings,
  returnTo,
  decisions,
  showYear = false,
  limit = 500,
}: {
  findings: Finding[];
  returnTo: string;
  decisions: { id: string; title: string }[];
  showYear?: boolean;
  limit?: number;
}) {
  const shown = findings.slice(0, limit);
  return (
    <>
      <table className="agate" aria-label="Continuity findings">
        <thead>
          <tr>
            {showYear && <th>Year</th>}
            <th>Level</th>
            <th>Rule</th>
            <th>Finding</th>
            <th>Records</th>
          </tr>
        </thead>
        <tbody>
          {shown.length === 0 && (
            <tr>
              <td colSpan={showYear ? 5 : 4} className="text-ink-3 italic">No findings.</td>
            </tr>
          )}
          {shown.map((f) => (
            <tr key={f.key} className={f.excepted ? "opacity-60" : undefined}>
              {showYear && <td className="num">{f.year ?? "—"}</td>}
              <td>{f.excepted ? <Pill>excepted</Pill> : <LevelPill level={f.level} />}</td>
              <td className="text-xs whitespace-nowrap">{RULES[f.code].label}</td>
              <td className="text-sm">
                {f.message}
                {!f.excepted && f.level !== "info" && (
                  <details className="mt-1">
                    <summary className="text-xs link cursor-pointer">Document as an intended exception…</summary>
                    <div className="mt-1 max-w-lg">
                      <AdminForm action={approveExceptionAction} submitLabel="Approve exception" compact>
                        <Hidden name="findingKey" value={f.key} />
                        <Hidden name="returnTo" value={returnTo} />
                        <TextArea name="reason" label="Why this is correct" required rows={2} />
                        {decisions.length > 0 && <Select name="divergenceNoteId" label="Supporting decision" options={decisions.map((d) => ({ value: d.id, label: d.title }))} placeholder="—" />}
                      </AdminForm>
                    </div>
                  </details>
                )}
              </td>
              <td><RefLinks refs={f.refs} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {findings.length > shown.length && <p className="text-xs text-ink-3 mt-1">{findings.length - shown.length} more not shown; narrow the filter.</p>}
    </>
  );
}
