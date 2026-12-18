import Link from "next/link";
import { AdminForm } from "@/components/admin/AdminForm";
import { ActionButton } from "@/components/admin/ActionButton";
import { Hidden, TextArea } from "@/components/admin/fields";
import { FindingsTable } from "@/components/admin/FindingsTable";
import { Card, Notice, PageHeader, SavedNotice } from "@/components/admin/ui";
import { countFindings, RULES, type Level, type RuleCode } from "@/canon/continuity";
import { previewContinuity } from "@/domain/canon";
import { db } from "@/lib/db";
import { ARCHIVE_FIRST_YEAR, getUniverse } from "@/lib/universe";
import { revokeExceptionAction, runContinuityAction } from "../actions";

export const metadata = { title: "Continuity Checker" };

export default async function ContinuityPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; level?: string; rule?: string; excepted?: string; saved?: string }>;
}) {
  const sp = await searchParams;
  const u = await getUniverse();
  const yr = (v: string | undefined) => (v && /^\d{4}$/.test(v) ? Number(v) : null);
  const from = yr(sp.from);
  const to = yr(sp.to);
  const level = (["error", "warning", "info"] as const).includes(sp.level as Level) ? (sp.level as Level) : null;
  const rule = sp.rule && sp.rule in RULES ? (sp.rule as RuleCode) : null;
  const showExcepted = sp.excepted === "1";

  const [res, runs, exceptions, decisions] = await Promise.all([
    previewContinuity(from, to),
    db.continuityRun.findMany({ orderBy: { ranAt: "desc" }, take: 8, select: { id: true, ranAt: true, yearFrom: true, yearTo: true, errors: true, warnings: true, infos: true, excepted: true, durationMs: true, ranBy: { select: { name: true } } } }),
    db.continuityException.findMany({ orderBy: [{ year: "asc" }, { approvedAt: "asc" }], include: { approvedBy: { select: { name: true } }, divergenceNote: { select: { id: true, title: true } } } }),
    db.divergenceNote.findMany({ where: { decision: "APPROVED" }, select: { id: true, title: true }, orderBy: { title: "asc" } }),
  ]);
  const findings = res.findings.filter((f) => (!level || f.level === level) && (!rule || f.code === rule) && (showExcepted || !f.excepted));
  const shownCounts = countFindings(findings);
  const qs = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== "saved") as [string, string][]).toString();
  const returnTo = `/admin/canon/continuity${qs ? `?${qs}` : ""}`;

  return (
    <>
      <PageHeader title="Continuity Checker" kicker="Canon management · admin only" back={{ href: "/admin/canon", label: "Archive completion" }} />
      <SavedNotice saved={sp.saved} />
      <div className="mb-4 max-w-4xl">
        <Notice>
          Checks relationships across seasons: careers against birth, death, debut and retirement; teams against formation, closure and ownership; manufacturers and
          car models against their years; tracks and configurations against their dates; calculated champions against approved canon; race dates and order; points
          systems; and published texts awaiting review. The checker never changes a record. Correct the record on its own page, or approve a documented exception.
        </Notice>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 mb-6">
        <Card title="Record a Check">
          <p className="text-sm mb-2">A recorded check is what each season&apos;s “Continuity checked” step reads. Leave the years blank to check the whole archive ({ARCHIVE_FIRST_YEAR}–{u.lastCompletedYear}).</p>
          <ActionButton action={runContinuityAction} label="Run and record" variant="primary">
            <span className="flex gap-2 mb-1">
              <input name="from" className="field-input num w-24" placeholder="From" inputMode="numeric" defaultValue={from ?? ""} />
              <input name="to" className="field-input num w-24" placeholder="To" inputMode="numeric" defaultValue={to ?? ""} />
            </span>
          </ActionButton>
        </Card>
        <Card title="Recent Checks">
          <table className="agate">
            <thead><tr><th>When</th><th>Years</th><th className="r">Err</th><th className="r">Warn</th><th className="r">Info</th><th className="r">Exc</th><th>By</th></tr></thead>
            <tbody>
              {runs.length === 0 && <tr><td colSpan={7} className="text-ink-3 italic">No checks recorded yet.</td></tr>}
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap text-xs">{r.ranAt.toISOString().slice(0, 16).replace("T", " ")}</td>
                  <td className="text-xs">{r.yearFrom ?? ARCHIVE_FIRST_YEAR}–{r.yearTo ?? u.lastCompletedYear}</td>
                  <td className="r">{r.errors}</td><td className="r">{r.warnings}</td><td className="r">{r.infos}</td><td className="r">{r.excepted}</td>
                  <td className="text-xs">{r.ranBy?.name ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      <form className="flex flex-wrap items-end gap-3 mb-3 text-sm" method="get">
        <label><span className="display text-xs font-semibold tracking-wider text-ink-2 block">From</span><input name="from" defaultValue={from ?? ""} className="field-input num w-24" /></label>
        <label><span className="display text-xs font-semibold tracking-wider text-ink-2 block">To</span><input name="to" defaultValue={to ?? ""} className="field-input num w-24" /></label>
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Level</span>
          <select name="level" defaultValue={level ?? ""} className="field-input"><option value="">All</option><option value="error">Errors</option><option value="warning">Warnings</option><option value="info">Information</option></select>
        </label>
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Rule</span>
          <select name="rule" defaultValue={rule ?? ""} className="field-input">
            <option value="">All rules</option>
            {(Object.keys(RULES) as RuleCode[]).map((k) => <option key={k} value={k}>{RULES[k].label}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1"><input type="checkbox" name="excepted" value="1" defaultChecked={showExcepted} className="accent-red" /> Show excepted</label>
        <button className="btn btn-sm" type="submit">Filter</button>
        {qs && <Link className="link text-xs" href="/admin/canon/continuity">Reset</Link>}
      </form>
      <p className="text-sm mb-2" role="status">
        Current findings: <strong>{shownCounts.errors}</strong> errors · <strong>{shownCounts.warnings}</strong> warnings · <strong>{shownCounts.infos}</strong> information
        {res.counts.excepted ? ` · ${res.counts.excepted} excepted` : ""}
      </p>
      <FindingsTable findings={findings} returnTo={returnTo} decisions={decisions} showYear />

      <h2 className="display text-xl font-bold border-b-2 border-ink mt-8 mb-2">Approved Exceptions</h2>
      <table className="agate">
        <thead><tr><th>Year</th><th>Rule</th><th>Finding</th><th>Reason</th><th>Decision</th><th>Approved</th><th></th></tr></thead>
        <tbody>
          {exceptions.length === 0 && <tr><td colSpan={7} className="text-ink-3 italic">None.</td></tr>}
          {exceptions.map((e) => (
            <tr key={e.id}>
              <td className="num">{e.year ?? "—"}</td>
              <td className="text-xs">{RULES[e.ruleCode as RuleCode]?.label ?? e.ruleCode}</td>
              <td className="text-xs">{e.summary}</td>
              <td className="text-xs">{e.reason}</td>
              <td className="text-xs">{e.divergenceNote ? <Link className="link" href={`/admin/divergence/${e.divergenceNote.id}`}>{e.divergenceNote.title}</Link> : "—"}</td>
              <td className="text-xs whitespace-nowrap">{e.approvedAt.toISOString().slice(0, 10)}{e.approvedBy ? ` · ${e.approvedBy.name}` : ""}</td>
              <td>
                <details>
                  <summary className="text-xs link cursor-pointer">Withdraw…</summary>
                  <div className="mt-1 w-64">
                    <AdminForm action={revokeExceptionAction.bind(null, e.id)} submitLabel="Withdraw" compact>
                      <Hidden name="returnTo" value={returnTo} />
                      <TextArea name="reason" label="Reason" required rows={2} />
                    </AdminForm>
                  </div>
                </details>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
