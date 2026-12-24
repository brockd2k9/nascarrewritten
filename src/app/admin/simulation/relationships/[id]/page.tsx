import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, Select, TextArea, TextField } from "@/components/admin/fields";
import { ResearchPanel } from "@/components/admin/ResearchPanel";
import { BasisPill, SimulatedBanner, StatusPill } from "@/components/admin/simulation";
import { Card, Notice, PageHeader, SavedNotice } from "@/components/admin/ui";
import { personOptions } from "@/lib/admin-options";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { getUniverse } from "@/lib/universe";
import { effectiveRelationships, RELATIONSHIP_LABEL, relationshipFactor } from "@/simulation/relationships";
import { addRelationshipEventAction, decideRelationshipAction, deleteRelationshipEventAction, setRelationshipStatusAction, updateRelationshipAction } from "../../actions";
import { RelationshipForm } from "../../RelationshipForm";
import { raceLabel, SEASON_REF } from "@/lib/series";

export default async function RelationshipPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const rel = await db.driverRelationship.findUnique({
    where: { id },
    include: {
      driverA: { select: { id: true, firstName: true, lastName: true, suffix: true } },
      driverB: { select: { id: true, firstName: true, lastName: true, suffix: true } },
      decidedBy: { select: { name: true } },
      events: { orderBy: [{ year: "asc" }, { createdAt: "asc" }], include: { race: { select: { id: true, name: true } } } },
    },
  });
  if (!rel) notFound();
  const u = await getUniverse();
  const [people, storylines, races] = await Promise.all([
    personOptions(),
    db.storyline.findMany({ select: { id: true, title: true, startYear: true }, orderBy: [{ startYear: "asc" }, { title: "asc" }] }),
    db.race.findMany({
      where: { season: { year: { gte: rel.startYear, lte: rel.endYear ?? u.currentYear } }, entries: { some: { driverId: rel.driverAId } }, AND: { entries: { some: { driverId: rel.driverBId } } } },
      select: { id: true, name: true, season: SEASON_REF },
      orderBy: [{ season: { year: "asc" } }, { sequence: "asc" }],
      take: 300,
    }),
  ]);
  const title = `${displayName(rel.driverA)} ${rel.mutual ? "–" : "→"} ${displayName(rel.driverB)}`;
  const through = Math.min(rel.endYear ?? u.lastCompletedYear, u.lastCompletedYear);
  const asSim = { ...rel, events: rel.events };
  const perYear = Array.from({ length: Math.max(0, through - rel.startYear + 1) }, (_, i) => rel.startYear + i).map((y) => ({
    year: y,
    eff: effectiveRelationships([{ ...asSim, decision: "APPROVED", status: "ACTIVE" }], y).find((e) => e.fromId === rel.driverAId),
  }));

  return (
    <>
      <PageHeader title={title} kicker={`${rel.type === "OTHER" ? rel.customType : RELATIONSHIP_LABEL[rel.type]} · ${rel.startYear}–${rel.endYear ?? "open"} · admin only`} back={{ href: "/admin/simulation/relationships", label: "Driver Relationships" }} />
      <SavedNotice saved={saved} />
      <SimulatedBanner>Used by the simulator only while approved and active, and only for seasons within its span.</SimulatedBanner>

      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <div className="max-w-3xl space-y-6">
          <RelationshipForm action={updateRelationshipAction.bind(null, id)} rel={rel} people={people} storylines={storylines} />

          <section id="events" className="scroll-mt-4">
            <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">History</h2>
            <p className="text-sm text-ink-2 mb-2">Events that moved the relationship, each with its basis. Tension and respect in a season are the starting values plus the changes up to that season.</p>
            <table className="agate" aria-label="Relationship events">
              <thead><tr><th>Year</th><th>Event</th><th>Tension</th><th>Respect</th><th>Basis</th><th></th></tr></thead>
              <tbody>
                {rel.events.length === 0 && <tr><td colSpan={6} className="text-ink-3 italic">No events.</td></tr>}
                {rel.events.map((e) => (
                  <tr key={e.id}>
                    <td className="num">{e.year}</td>
                    <td>
                      <strong>{e.title}</strong>
                      {e.description && <div className="text-xs text-ink-2 whitespace-pre-line">{e.description}</div>}
                      {e.race && <div className="text-xs"><Link className="link" href={`/admin/races/${e.race.id}`}>{e.race.name}</Link></div>}
                      {e.consequenceId && <div className="text-xs"><Link className="link" href={`/admin/simulation/consequences/${e.consequenceId}`}>From an approved consequence</Link></div>}
                    </td>
                    <td className="num">{e.tensionDelta > 0 ? `+${e.tensionDelta}` : e.tensionDelta || ""}</td>
                    <td className="num">{e.respectDelta > 0 ? `+${e.respectDelta}` : e.respectDelta || ""}</td>
                    <td><BasisPill basis={e.basis} /></td>
                    <td>{!e.consequenceId && <ActionButton action={deleteRelationshipEventAction.bind(null, id, e.id)} label="Remove" confirm="Remove this event?" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rel.decision !== "REJECTED" && (
              <details className="mt-3">
                <summary className="text-sm link cursor-pointer">Add an event…</summary>
                <div className="mt-2">
                  <AdminForm action={addRelationshipEventAction.bind(null, id)} submitLabel="Add event" compact>
                    <FieldRow cols={3}>
                      <NumberField name="year" label="Season" required />
                      <TextField name="title" label="What happened" required className="md:col-span-2" />
                    </FieldRow>
                    <TextArea name="description" label="Detail and source" rows={2} />
                    <FieldRow cols={4}>
                      <NumberField name="tensionDelta" label="Tension change" placeholder="0" />
                      <NumberField name="respectDelta" label="Respect change" placeholder="0" />
                      <Select name="basis" label="Basis" options={[{ value: "RESEARCHED", label: "Researched" }, { value: "ALTERNATE_HISTORY", label: "Alternate history" }]} />
                      <Select name="raceId" label="Race" placeholder="—" options={races.map((r) => ({ value: r.id, label: raceLabel(r) }))} />
                    </FieldRow>
                  </AdminForm>
                </div>
              </details>
            )}
          </section>

          <section>
            <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Season by season</h2>
            <table className="agate" aria-label="Relationship by season">
              <thead><tr><th>Season</th><th>Tension</th><th>Respect</th><th>Simulator effect (aggression × / contact ×)</th></tr></thead>
              <tbody>
                {perYear.length === 0 && <tr><td colSpan={4} className="text-ink-3 italic">No completed seasons in its span.</td></tr>}
                {perYear.map(({ year, eff }) => (
                  <tr key={year}>
                    <td className="num">{year}</td>
                    <td className="num">{eff?.tension ?? "unknown"}</td>
                    <td className="num">{eff?.respect ?? "unknown"}</td>
                    <td className="num text-xs">{eff ? `${relationshipFactor(eff).aggression.toFixed(2)} / ${relationshipFactor(eff).contact.toFixed(2)}` : "—"}{rel.decision !== "APPROVED" || rel.status !== "ACTIVE" ? " (not in force)" : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>

        <div className="space-y-6">
          <Card title="Decision">
            <p className="text-sm mb-2">
              <StatusPill status={rel.decision} /> <BasisPill basis={rel.basis} /> {rel.decision === "APPROVED" && <StatusPill status={rel.status} />}
              {rel.decidedAt && <span className="text-xs text-ink-3"> {rel.decidedAt.toISOString().slice(0, 10)}{rel.decidedBy ? ` · ${rel.decidedBy.name}` : ""}</span>}
            </p>
            {rel.decisionNote && <p className="text-sm whitespace-pre-line mb-2">{rel.decisionNote}</p>}
            {rel.decision === "PROPOSED" && (
              <>
                <Notice tone="warn">
                  {rel.basis === "RESEARCHED"
                    ? "Approval needs at least one attached source that is verified, single-source or conflicting."
                    : "An alternate-history relationship is approved as a deliberate development of this universe, with a note saying why."}
                </Notice>
                <div className="mt-3">
                  <AdminForm action={decideRelationshipAction.bind(null, id)} submitLabel="Record decision" compact>
                    <Select name="decision" label="Decision" options={[{ value: "APPROVED", label: "Approve" }, { value: "REJECTED", label: "Reject" }]} />
                    <TextArea name="note" label="Note" rows={2} />
                  </AdminForm>
                </div>
              </>
            )}
            {rel.decision === "APPROVED" && (
              <div className="mt-3">
                <AdminForm action={setRelationshipStatusAction.bind(null, id)} submitLabel="Change status" compact>
                  <Select name="status" label="Status" options={(["ACTIVE", "DORMANT", "RESOLVED"] as const).filter((s) => s !== rel.status).map((s) => ({ value: s, label: s.toLowerCase() }))} />
                  <TextArea name="reason" label="Reason (required)" rows={2} />
                </AdminForm>
              </div>
            )}
          </Card>
          <ResearchPanel field="driverRelationshipId" id={id} />
          <Card title="Drivers">
            <ul className="text-sm space-y-1">
              {[rel.driverA, rel.driverB].map((p) => (
                <li key={p.id}><Link className="link" href={`/admin/simulation/ratings/driver/${p.id}`}>{displayName(p)}</Link> · <Link className="link text-xs" href={`/admin/people/${p.id}`}>archive record</Link></li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
