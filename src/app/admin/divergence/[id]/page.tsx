import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { DecisionPill } from "@/components/admin/canon";
import { Select, TextArea, TextField } from "@/components/admin/fields";
import { ResearchPanel } from "@/components/admin/ResearchPanel";
import { Card, Notice, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { divergenceImpact } from "@/domain/canon";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { eventFromDivergenceAction } from "../../timeline/actions";
import { addDivergenceLinkAction, decideDivergenceAction, deleteDivergenceAction, flagDivergenceImpactAction, removeDivergenceLinkAction, updateDivergenceAction } from "../actions";
import { DivergenceForm } from "../DivergenceForm";
import { raceLabel, SEASON_REF, seasonLabel, SERIES_REF } from "@/lib/series";

const KIND_LABEL: Record<string, string> = {
  RACE_RECAP: "Race recap",
  SEASON_SUMMARY: "Season summary",
  BIOGRAPHY: "Biography",
  TEAM_HISTORY: "Team history",
  TRACK_HISTORY: "Track history",
  MANUFACTURER_HISTORY: "Manufacturer history",
  ARTICLE: "Article",
};

export default async function EditDivergencePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const note = await db.divergenceNote.findUnique({
    where: { id },
    include: {
      timelineEvents: { select: { id: true, title: true, isPublic: true } },
      decidedBy: { select: { name: true } },
      links: {
        include: {
          person: { select: { id: true, firstName: true, lastName: true, suffix: true } },
          team: { select: { id: true, name: true } },
          manufacturer: { select: { id: true, name: true } },
          track: { select: { id: true, name: true } },
          race: { select: { id: true, name: true, season: SEASON_REF } },
          season: { select: { id: true, year: true, series: SERIES_REF } },
        },
      },
      exceptions: { select: { id: true, summary: true, year: true } },
    },
  });
  if (!note) notFound();
  const impact = await divergenceImpact(id);
  const publishedAffected = impact.documents.filter((d) => d.published).length;

  return (
    <>
      <PageHeader
        title={note.title}
        kicker="Alternate-history decision · admin only"
        back={{ href: "/admin/divergence", label: "Divergence ledger" }}
        actions={
          <>
            {note.decision === "APPROVED" && <ActionButton action={eventFromDivergenceAction.bind(null, id)} label="Start a timeline event" variant="secondary" />}
            <ActionButton action={deleteDivergenceAction.bind(null, id)} label="Delete" confirm="Delete this ledger entry?" />
          </>
        }
      />
      <SavedNotice saved={saved} />

      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <div className="max-w-3xl"><DivergenceForm action={updateDivergenceAction.bind(null, id)} note={note} /></div>

        <div className="space-y-6">
          <Card title="Decision">
            <p className="text-sm mb-2">
              <DecisionPill decision={note.decision} />
              {note.decidedAt && <span className="text-xs text-ink-3"> {note.decidedAt.toISOString().slice(0, 10)}{note.decidedBy ? ` · ${note.decidedBy.name}` : ""}</span>}
            </p>
            {note.decisionNote && <p className="text-sm whitespace-pre-line mb-2">{note.decisionNote}</p>}
            {note.decision === "PROPOSED" && <Notice tone="warn">A proposal is not canon. Seasons it affects show it as an open question until it is approved or rejected.</Notice>}
            <div className="mt-3">
              <AdminForm action={decideDivergenceAction.bind(null, id)} submitLabel="Record decision" compact>
                <Select
                  name="decision"
                  label="Decision"
                  options={[
                    { value: "APPROVED", label: "Approve as canon" },
                    { value: "REJECTED", label: "Reject" },
                    { value: "PROPOSED", label: "Return to proposed" },
                  ].filter((o) => o.value !== note.decision)}
                />
                <TextArea name="decisionNote" label="Note (required to reject or reopen)" rows={2} />
              </AdminForm>
            </div>
          </Card>

          <Card title="Linked Records">
            <div id="links" className="scroll-mt-4" />
            {note.links.length === 0 ? (
              <p className="text-sm text-ink-3">No records linked. Link the drivers, teams, makes, tracks, races and seasons this decision concerns so its impact can be traced.</p>
            ) : (
              <ul className="text-sm space-y-1">
                {note.links.map((l) => {
                  const [href, label] = l.person
                    ? [`/admin/people/${l.person.id}`, displayName(l.person)]
                    : l.team
                      ? [`/admin/teams/${l.team.id}`, l.team.name]
                      : l.manufacturer
                        ? [`/admin/manufacturers/${l.manufacturer.id}`, l.manufacturer.name]
                        : l.track
                          ? [`/admin/tracks/${l.track.id}`, l.track.name]
                          : l.race
                            ? [`/admin/races/${l.race.id}`, raceLabel(l.race)]
                            : l.season
                              ? [`/admin/canon/${l.season.year}`, seasonLabel(l.season)]
                              : ["#", "—"];
                  return (
                    <li key={l.id} className="flex items-center gap-2">
                      <Link className="link" href={href}>{label}</Link>
                      <ActionButton action={removeDivergenceLinkAction.bind(null, id, l.id)} label="Unlink" />
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mt-3">
              <AdminForm action={addDivergenceLinkAction.bind(null, id)} submitLabel="Link" compact>
                <TextField name="ref" label="Record" required placeholder="driver:slug, team:slug, track:slug, manufacturer:slug, season:1951, race:1951/slug" />
              </AdminForm>
            </div>
          </Card>

          <ResearchPanel field="divergenceNoteId" id={id} />
        </div>
      </div>

      <section id="impact" className="mt-8 scroll-mt-4">
        <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">What This Decision Touches</h2>
        <p className="text-sm text-ink-2 mb-3 max-w-3xl">
          Identified from the decision&apos;s year, the other seasons it affects and its linked records. Nothing here is changed automatically: each item is for
          review. {impact.records > 0 && <>{impact.records} record-book entries involve the affected seasons or linked records.</>}
        </p>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Seasons">
            <table className="agate">
              <thead><tr><th>Year</th><th>Plan</th><th>Standings</th></tr></thead>
              <tbody>
                {impact.seasons.length === 0 && <tr><td colSpan={3} className="text-ink-3 italic">No year or affected seasons given.</td></tr>}
                {impact.seasons.map((s) => (
                  <tr key={s.year}>
                    <td className="num"><Link className="link" href={`/admin/canon/${s.year}`}>{s.year}</Link></td>
                    <td className="text-xs">{s.complete ? <Pill tone="ok">complete</Pill> : s.plan ? s.plan.toLowerCase() : "no plan"}</td>
                    <td className="text-xs">{s.hasStandings ? "calculated — recheck" : "none yet"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {impact.timeline.length > 0 && (
              <p className="text-xs mt-2">
                Timeline: {impact.timeline.map((e, n) => <span key={e.id}>{n > 0 && ", "}<Link className="link" href={`/admin/timeline/${e.id}`}>{e.title}</Link>{e.isPublic ? "" : " (hidden)"}</span>)}
              </p>
            )}
            {impact.storylines.length > 0 && (
              <p className="text-xs mt-2">
                Storylines: {impact.storylines.map((st, n) => <span key={st.id}>{n > 0 && ", "}<Link className="link" href={`/admin/storylines/${st.id}`}>{st.title}</Link> ({st.startYear}–{st.endYear ?? "open"})</span>)}
              </p>
            )}
            {note.exceptions.length > 0 && <p className="text-xs mt-2">Supports {note.exceptions.length} continuity exception{note.exceptions.length === 1 ? "" : "s"}.</p>}
          </Card>
          <Card
            title="Texts to Review"
            actions={publishedAffected > 0 ? <ActionButton action={flagDivergenceImpactAction.bind(null, id)} label={`Flag ${publishedAffected} published for review`} variant="secondary" confirm="Flag every affected published text for editorial review?" /> : undefined}
          >
            <table className="agate">
              <thead><tr><th>Text</th><th>Kind</th><th>Why</th><th>State</th></tr></thead>
              <tbody>
                {impact.documents.length === 0 && <tr><td colSpan={4} className="text-ink-3 italic">No biographies, summaries, recaps or articles touch these records yet.</td></tr>}
                {impact.documents.map((d) => (
                  <tr key={d.id}>
                    <td><Link className="link" href={`/admin/content/${d.id}`}>{d.title}</Link></td>
                    <td className="text-xs">{KIND_LABEL[d.kind] ?? d.kind}</td>
                    <td className="text-xs">{d.why}</td>
                    <td className="text-xs">{d.needsReview ? <Pill tone="warn">needs review</Pill> : d.published ? "published" : "draft"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      </section>
    </>
  );
}
