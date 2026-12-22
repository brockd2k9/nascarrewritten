import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/AdminForm";
import { Select, TextArea } from "@/components/admin/fields";
import { SimulatedBanner, StatusPill, label } from "@/components/admin/simulation";
import { Card, Notice, PageHeader, SavedNotice } from "@/components/admin/ui";
import { consequenceConflicts } from "@/domain/consequences";
import { LINEUP_KINDS } from "@/domain/silly-season";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { decideConsequenceAction, modifyConsequenceAction } from "../../actions";
import { ConsequenceFields } from "../../ConsequenceFields";

const OPEN = ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"];

export default async function ConsequencePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const c = await db.consequenceProposal.findUnique({
    where: { id },
    include: {
      run: { select: { id: true, title: true, status: true } },
      person: { select: { id: true, firstName: true, lastName: true, suffix: true } },
      person2: { select: { id: true, firstName: true, lastName: true, suffix: true } },
      decidedBy: { select: { name: true } },
    },
  });
  if (!c) notFound();
  const conflicts = await consequenceConflicts(db, c.affectedYears);
  const open = OPEN.includes(c.status);
  const sourceEvent = c.sourceEventId ? await db.simulationEvent.findUnique({ where: { id: c.sourceEventId }, select: { raceKey: true, lap: true, description: true, classification: true } }) : null;
  const records = (c.affectedRecords as string[] | null) ?? [];
  const blocked = conflicts.some((x) => x.level === "blocking") || (c.run && c.run.status !== "APPROVED");

  return (
    <>
      <PageHeader title={c.title} kicker={`${label(c.kind)} · ${c.affectedYears.join(", ")} · admin only`} back={{ href: "/admin/simulation/consequences", label: "Consequence Review" }} />
      <SavedNotice saved={saved} />
      <SimulatedBanner>{c.run ? "Proposed by a simulation. A suggestion for review, not a fact." : "Waiting for an administrator's decision."}</SimulatedBanner>

      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <div className="max-w-3xl space-y-6">
          <table className="agate" aria-label="Consequence">
            <tbody>
              <tr><th className="w-48 text-left">1. What happened</th><td className="whitespace-pre-line">{c.whatHappened}</td></tr>
              <tr><th className="text-left">2. Why proposed</th><td className="whitespace-pre-line">{c.rationale}</td></tr>
              <tr><th className="text-left">3. Data that influenced it</th><td>{c.influences ? <pre className="text-xs whitespace-pre-wrap">{JSON.stringify(c.influences, null, 1)}</pre> : "—"}{sourceEvent && <div className="text-xs mt-1">Source event: {sourceEvent.raceKey} lap {sourceEvent.lap} — {sourceEvent.description} ({label(sourceEvent.classification)})</div>}</td></tr>
              <tr><th className="text-left">4. Immediate effects</th><td className="whitespace-pre-line">{c.immediateEffects ?? "—"}</td></tr>
              <tr><th className="text-left">5. Potential future effects</th><td className="whitespace-pre-line">{c.futureEffects ?? "—"}</td></tr>
              <tr><th className="text-left">6. Seasons affected</th><td className="num">{c.affectedYears.map((y) => <Link key={y} className="link mr-2" href={`/admin/canon/${y}`}>{y}</Link>)}</td></tr>
              <tr><th className="text-left">7. Records potentially affected</th><td className="text-xs">{records.length ? records.join(", ") : "—"}</td></tr>
              <tr><th className="text-left">8. Editorial content to review</th><td className="whitespace-pre-line">{c.editorialNotes ?? "—"}</td></tr>
              <tr><th className="text-left">Change on approval</th><td>{c.payload && LINEUP_KINDS.has(c.kind) ? <span className="text-sm">{c.immediateEffects ?? c.title} Only races of the season still to be run change.</span> : c.payload ? <pre className="text-xs whitespace-pre-wrap">{JSON.stringify(c.payload, null, 1)}</pre> : <span className="text-sm">{["RELATIONSHIP_CHANGE", "NEW_RELATIONSHIP", "RATING_CHANGE"].includes(c.kind) ? "None yet: modify to add one." : "Becomes a proposed decision in Decisions & Divergence (no archive record changes)."}</span>}</td></tr>
            </tbody>
          </table>

          {open && (
            <details>
              <summary className="text-sm link cursor-pointer">Modify…</summary>
              <div className="mt-2">
                <AdminForm action={modifyConsequenceAction.bind(null, id)} submitLabel="Save changes" reasonField>
                  <ConsequenceFields d={{ ...c, affectedYears: c.affectedYears, payload: c.payload }} />
                </AdminForm>
              </div>
            </details>
          )}
        </div>

        <div className="space-y-6">
          <Card title="Decision">
            <p className="text-sm mb-2">
              <StatusPill status={c.status} />
              {c.decidedAt && <span className="text-xs text-ink-3"> {c.decidedAt.toISOString().slice(0, 10)}{c.decidedBy ? ` · ${c.decidedBy.name}` : ""}</span>}
            </p>
            {c.decisionNote && <p className="text-sm whitespace-pre-line mb-2">{c.decisionNote}</p>}
            {c.appliedChangeSetId && <p className="text-xs">Applied in <Link className="link" href={`/admin/history/${c.appliedChangeSetId}`}>change set</Link>.</p>}
            {c.divergenceNoteId && <p className="text-xs">Created a <Link className="link" href={`/admin/divergence/${c.divergenceNoteId}`}>proposed decision</Link> for the canon workflow.</p>}
            {conflicts.length > 0 && (
              <div className="mt-2 space-y-1">
                {conflicts.map((x, i) => <Notice key={i} tone={x.level === "blocking" ? "warn" : "info"}><strong>{x.level === "blocking" ? "Blocks approval" : "Note"}:</strong> {x.message}</Notice>)}
              </div>
            )}
            {c.run && c.run.status !== "APPROVED" && open && (
              <div className="mt-2"><Notice tone="warn">The simulation <Link className="link" href={`/admin/simulation/runs/${c.run.id}`}>{c.run.title}</Link> is {label(c.run.status).toLowerCase()}. Approve the simulation before approving this.</Notice></div>
            )}
            {open && (
              <div className="mt-3">
                <AdminForm action={decideConsequenceAction.bind(null, id)} submitLabel="Record decision" compact>
                  <Select
                    name="action"
                    label="Action"
                    options={[
                      ...(blocked ? [] : [{ value: "APPROVE", label: "Approve" }]),
                      { value: "REJECT", label: "Reject" },
                      ...(c.status !== "DEFERRED" ? [{ value: "DEFER", label: "Defer" }] : []),
                      ...(c.status !== "RESEARCH_REQUESTED" ? [{ value: "REQUEST_RESEARCH", label: "Request research" }] : []),
                    ]}
                  />
                  <TextArea name="note" label="Note (required except to approve)" rows={2} />
                </AdminForm>
              </div>
            )}
          </Card>
          <Card title="Involves">
            <ul className="text-sm space-y-1">
              {[c.person, c.person2].filter((p) => !!p).map((p) => <li key={p!.id}><Link className="link" href={`/admin/simulation/ratings/driver/${p!.id}`}>{displayName(p!)}</Link></li>)}
              {!c.person && !c.person2 && <li className="text-ink-3">No person linked.</li>}
            </ul>
            {c.run && <p className="text-xs mt-2">From <Link className="link" href={`/admin/simulation/runs/${c.run.id}`}>{c.run.title}</Link></p>}
          </Card>
        </div>
      </div>
    </>
  );
}
