import Link from "next/link";
import { StagePill, StepLegend, StepMark } from "@/components/admin/canon";
import { Card, Notice, PageHeader } from "@/components/admin/ui";
import { loadArchiveProgress } from "@/canon/progress";
import { STAGES, STAGE_LABEL, type Stage } from "@/canon/stages";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { ARCHIVE_FIRST_YEAR, getUniverse } from "@/lib/universe";
import { BulkDecide, type BulkAction } from "@/components/admin/BulkDecide";
import { bulkApproveSeasonsAction } from "./actions";
import { archiveCompletion, ENTITY_FILTERS, entityGaps, type EntityFilter } from "@/lib/queries/canon";

export const metadata = { title: "Archive Completion" };

const BULK: BulkAction[] = [
  { value: "PLAN", label: "Approve season plans (canon)", button: "Approve plans", noteRule: "optional", notePlaceholder: "Recorded with every approval" },
  { value: "COMPLETE", label: "Approve as complete (not locked)", button: "Approve as complete", noteRule: "optional", notePlaceholder: "Recorded with every approval" },
];

const n = (v: number) => v.toLocaleString("en-US");

export default async function CanonDashboard({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; stage?: string; entity?: string; bulk?: string }> }) {
  const sp = await searchParams;
  const u = await getUniverse();
  const last = u.lastCompletedYear;
  const clamp = (v: string | undefined, d: number) => {
    const x = Number(v);
    return Number.isInteger(x) && x >= ARCHIVE_FIRST_YEAR && x <= last ? x : d;
  };
  const from = clamp(sp.from, ARCHIVE_FIRST_YEAR);
  const to = Math.max(from, clamp(sp.to, last));
  const stageFilter = (STAGES as readonly string[]).includes(sp.stage ?? "") ? (sp.stage as Stage) : null;
  const entity = (ENTITY_FILTERS as readonly string[]).includes(sp.entity ?? "") ? (sp.entity as EntityFilter) : null;

  const progress = await loadArchiveProgress(db);
  const completion = await archiveCompletion(db, progress, { from, to });
  const years = progress.years.filter((y) => y >= from && y <= to && (!stageFilter || progress.progress.get(y)!.stage === stageFilter));
  const championIds = [...new Set(years.map((y) => progress.facts.get(y)!.plan?.championId).filter((v): v is string => !!v))];
  const champions = new Map(
    (await db.person.findMany({ where: { id: { in: championIds } }, select: { id: true, firstName: true, lastName: true, suffix: true } })).map((p) => [p.id, displayName(p)]),
  );
  const gaps = entity ? await entityGaps(db, entity) : null;
  const c = completion;
  const totalYears = last - ARCHIVE_FIRST_YEAR + 1;

  return (
    <>
      <PageHeader
        title="Archive Completion"
        kicker="Canon management · admin only"
        actions={
          <>
            <Link href="/admin/canon/continuity" className="btn btn-secondary">Continuity checker</Link>
            <Link href="/admin/research" className="btn btn-secondary">Research</Link>
          </>
        }
      />

      <form className="flex flex-wrap items-end gap-3 mb-4 text-sm" method="get">
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">From</span>
          <input name="from" defaultValue={from} className="field-input num w-24" inputMode="numeric" />
        </label>
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">To</span>
          <input name="to" defaultValue={to} className="field-input num w-24" inputMode="numeric" />
        </label>
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Stage</span>
          <select name="stage" defaultValue={stageFilter ?? ""} className="field-input">
            <option value="">All stages</option>
            {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
          </select>
        </label>
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Records</span>
          <select name="entity" defaultValue={entity ?? ""} className="field-input">
            <option value="">—</option>
            {ENTITY_FILTERS.map((e) => <option key={e} value={e}>{e[0]!.toUpperCase() + e.slice(1)} with gaps</option>)}
          </select>
        </label>
        <button className="btn btn-sm" type="submit">Apply</button>
        {(sp.from || sp.to || sp.stage || sp.entity) && <Link href="/admin/canon" className="link text-xs">Reset</Link>}
      </form>

      <div className="grid gap-6 lg:grid-cols-3 mb-6">
        <Card title={`Completion · ${from}–${to}`}>
          <table className="agate" aria-label="Completion figures">
            <tbody>
              <tr><td>Seasons approved complete</td><td className="r"><strong>{c.complete}</strong> / {c.years}{c.years !== totalYears ? <span className="text-ink-3"> (of {totalYears})</span> : null}</td></tr>
              {STAGES.map((s) => <tr key={s}><td className="pl-4 text-ink-2">{STAGE_LABEL[s]}</td><td className="r">{c.stages[s]}</td></tr>)}
            </tbody>
          </table>
        </Card>
        <Card title="Races & Results">
          <table className="agate">
            <tbody>
              <tr><td>Points races entered</td><td className="r">{n(c.races.entered)} / {n(c.races.expected)}</td></tr>
              {c.races.yearsWithoutExpected > 0 && <tr><td className="pl-4 text-ink-2">Seasons with no established race count</td><td className="r">{c.races.yearsWithoutExpected}</td></tr>}
              <tr><td>Races with published results</td><td className="r">{n(c.results.published)} / {n(c.results.live)}</td></tr>
              <tr><td>Result entries</td><td className="r">{n(c.results.entries)}</td></tr>
              <tr><td>Published races without qualifying</td><td className="r">{n(c.qualifyingMissing)}</td></tr>
              <tr><td>Champions approved in canon</td><td className="r">{c.champions.approved}</td></tr>
              <tr><td className="pl-4 text-ink-2">verified against standings</td><td className="r">{c.champions.verified}</td></tr>
              <tr><td className="pl-4 text-ink-2">in conflict</td><td className={`r ${c.champions.conflicts ? "text-red font-semibold" : ""}`}>{c.champions.conflicts}</td></tr>
            </tbody>
          </table>
        </Card>
        <Card title="Editorial & Continuity">
          <table className="agate">
            <tbody>
              <tr><td>Season summaries missing</td><td className="r">{c.summariesMissing}</td></tr>
              <tr><td>Race recaps missing</td><td className="r">{n(c.recapsMissing)}</td></tr>
              <tr><td>Drivers raced, no published biography</td><td className="r">{n(c.biosMissing)}</td></tr>
              <tr><td>Published texts needing review</td><td className="r">{c.textsNeedingReview}</td></tr>
              <tr><td>Open review flags (all)</td><td className="r"><Link className="link" href="/admin/editorial">{c.openReviewFlags}</Link></td></tr>
              <tr><td>Continuity errors outstanding</td><td className={`r ${c.continuity.errors ? "text-red font-semibold" : ""}`}>{c.continuity.errors}</td></tr>
              <tr><td>Continuity warnings</td><td className="r">{c.continuity.warnings}</td></tr>
              <tr><td>Seasons with data never checked</td><td className="r">{c.continuity.unchecked}</td></tr>
              <tr><td>Seasons changed since last check</td><td className="r">{c.continuity.stale}</td></tr>
            </tbody>
          </table>
        </Card>
      </div>

      <Card title="Register">
        <table className="agate">
          <thead><tr><th>Records</th><th className="r">Total</th><th className="r">Not yet established</th><th></th></tr></thead>
          <tbody>
            <tr><td>Drivers</td><td className="r">{n(c.records.drivers)}</td><td className="r">{n(c.records.driversNoBirth)} birth date · {n(c.records.driversNoDebut)} debut season</td><td><Link className="link text-xs" href="?entity=drivers">List</Link></td></tr>
            <tr><td>Teams</td><td className="r">{n(c.records.teams)}</td><td className="r">{n(c.records.teamsNoFounded)} formation year</td><td><Link className="link text-xs" href="?entity=teams">List</Link></td></tr>
            <tr><td>Manufacturers</td><td className="r">{n(c.records.makes)}</td><td className="r">{n(c.records.makesNoParticipation)} participation years</td><td><Link className="link text-xs" href="?entity=manufacturers">List</Link></td></tr>
            <tr><td>Tracks</td><td className="r">{n(c.records.tracks)}</td><td className="r">{n(c.records.tracksNoOpened)} opening year</td><td><Link className="link text-xs" href="?entity=tracks">List</Link></td></tr>
          </tbody>
        </table>
        {!progress.statsVerified && progress.statsDiscrepancies > 0 && (
          <div className="mt-3"><Notice tone="warn">Stored statistics differ from a fresh recalculation ({progress.statsDiscrepancies} discrepancies). No season can be verified until this is resolved on the <Link className="link" href="/admin/statistics">Statistics Engine</Link> page.</Notice></div>
        )}
      </Card>

      {gaps && (
        <div className="mt-6">
          <Card title={`${entity![0]!.toUpperCase()}${entity!.slice(1)} with gaps`}>
            <table className="agate">
              <thead><tr><th>Record</th><th>Not yet established</th></tr></thead>
              <tbody>
                {gaps.length === 0 && <tr><td colSpan={2} className="text-ink-3 italic">None.</td></tr>}
                {gaps.map((g) => (
                  <tr key={g.id}><td><Link className="link" href={g.href}>{g.name}</Link></td><td className="text-xs">{g.gaps.join(", ")}</td></tr>
                ))}
              </tbody>
            </table>
            {gaps.length === 200 && <p className="text-xs text-ink-3 mt-2">First 200 shown.</p>}
          </Card>
        </div>
      )}

      <h2 className="display text-xl font-bold mt-8 mb-2 border-b-2 border-ink">Seasons</h2>
      <StepLegend />
      {sp.bulk && <div role="status" className="mt-2 border-l-4 border-ok bg-ok/10 px-3 py-2 text-sm">{sp.bulk}</div>}
      <p className="text-xs text-ink-3 mt-2 max-w-3xl">
        Tick seasons to approve several at once. Each season is checked exactly as on its own page (a plan needs a champion and no conflict with the records; a season
        must have every step done) and gets its own entry in the change history. Bulk approval never locks a season.
      </p>
      <BulkDecide action={bulkApproveSeasonsAction} actions={BULK} noun={["season", "seasons"]} selectable={years.filter((y) => progress.facts.get(y)!.plan && progress.progress.get(y)!.stage !== "COMPLETE").length}>
      <div className="overflow-x-auto mt-2">
        <table className="agate" aria-label="Season population status">
          <thead>
            <tr>
              <th className="w-8"><span className="sr-only">Select</span></th>
              <th>Year</th>
              <th>Stage</th>
              {["Canon", "Pts", "Sched", "Reg", "Res", "Qual", "Day", "Stand", "Champ", "Edit", "Cont", "Appr"].map((h, i) => (
                <th key={h} className="c" title={progress.progress.get(progress.years[0]!)?.steps[i]?.label}>{h}</th>
              ))}
              <th>Planned champion</th>
              <th className="r">Races</th>
              <th className="r">Results</th>
            </tr>
          </thead>
          <tbody>
            {years.length === 0 && <tr><td colSpan={18} className="text-ink-3 italic">No seasons match.</td></tr>}
            {years.map((y) => {
              const p = progress.progress.get(y)!;
              const f = progress.facts.get(y)!;
              const expected = f.plan?.plannedRaceCount ?? f.season?.scheduledRaceCount ?? null;
              return (
                <tr key={y}>
                  <td>{f.plan && p.stage !== "COMPLETE" && <input type="checkbox" name="ids" value={y} aria-label={`Select ${y}`} />}</td>
                  <td className="num"><Link className="link font-semibold" href={`/admin/canon/${y}`}>{y}</Link></td>
                  <td><StagePill stage={p.stage} /></td>
                  {p.steps.map((s) => <td key={s.key} className="c"><StepMark state={s.state} title={`${s.label} — ${s.detail}`} /></td>)}
                  <td className="text-xs">{f.plan?.championId ? champions.get(f.plan.championId) : <span className="text-ink-3">—</span>}{f.plan && f.plan.status !== "APPROVED" && f.plan.championId ? <span className="text-ink-3"> (draft)</span> : null}</td>
                  <td className="r">{f.races.points}{expected != null ? ` / ${expected}` : ""}</td>
                  <td className="r">{f.races.published} / {f.races.total - f.races.cancelled}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </BulkDecide>
    </>
  );
}
