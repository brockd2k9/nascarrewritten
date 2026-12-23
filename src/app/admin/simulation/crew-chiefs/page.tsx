import Link from "next/link";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, Select, TextArea } from "@/components/admin/fields";
import { EmptyRow, Notice, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { starterLeft } from "@/domain/crew-chiefs";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { CHIEF_MAX, CHIEF_MIN, CHIEF_MIN_STARTS } from "@/simulation/crew-chiefs";
import { addStarterCrewChiefsAction, createTenureAction, decideTenureAction, deleteTenureAction } from "../actions";

export const metadata = { title: "Crew Chiefs" };

const TONE = { APPROVED: "ok", PROPOSED: "warn", REJECTED: "muted" } as const;

export default async function CrewChiefsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const [tenures, proposals, people, teams, starter] = await Promise.all([
    db.crewChiefTenure.findMany({
      orderBy: [{ startYear: "asc" }, { createdAt: "asc" }],
      include: { team: { select: { id: true, name: true } }, person: { select: { id: true, firstName: true, lastName: true, suffix: true } } },
    }),
    db.consequenceProposal.findMany({ where: { kind: "CREW_CHIEF_CHANGE", status: { in: ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"] } }, orderBy: { createdAt: "desc" }, select: { id: true, title: true } }),
    db.person.findMany({ select: { id: true, firstName: true, lastName: true, suffix: true }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }] }),
    db.team.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    starterLeft(),
  ]);
  return (
    <>
      <PageHeader
        title="Crew Chiefs"
        kicker="Simulation Center"
        actions={starter.add.length ? <ActionButton action={addStarterCrewChiefsAction} label={`Add suggested pairings (${starter.add.length})`} variant="secondary" /> : undefined}
      />
      <SavedNotice saved={saved} />
      <div className="mb-4 max-w-3xl">
        <Notice>
          The crew chief register lists real crew chiefs and the teams and seasons they worked for. The simulator only uses pairings you approve. The suggested
          pairings come from Wikipedia (each row gives its source): check each one before you approve it; a crew chief not yet in the people register is added
          only when you approve. After a season, the silly season may propose a crew chief leaving a team after a poor season (sometimes hired by a team that did
          well and has none on record), and a free crew chief joining a team. You can propose your own on the Silly Season page. Each waits for your approval.
          A crew chief&apos;s rating comes from the top-five finishes of his teams in this universe over the three seasons before (at least {CHIEF_MIN_STARTS}{" "}
          starts): from {CHIEF_MIN} to +{CHIEF_MAX} preparation points (setup and pit work, out of 100). A team he joins in this universe gains it; a team he
          leaves early loses it.
          {starter.noTeam > 0 && ` ${starter.noTeam} suggested pairings are left out because their team is not in the register.`}
        </Notice>
      </div>

      {proposals.length > 0 && (
        <section className="max-w-3xl mb-8">
          <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Waiting for your decision</h2>
          <ul className="list-disc pl-5 text-sm">
            {proposals.map((p) => <li key={p.id}><Link className="link" href={`/admin/simulation/consequences/${p.id}`}>{p.title}</Link></li>)}
          </ul>
        </section>
      )}

      <table className="agate mb-8" aria-label="Crew chief register">
        <thead><tr><th>Crew chief</th><th>Team</th><th>Years</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {tenures.length === 0 && <EmptyRow cols={5}>No pairings yet. Add the suggested pairings, or add one below.</EmptyRow>}
          {tenures.map((t) => (
            <tr key={t.id}>
              <td>
                {t.person ? <Link className="link font-semibold" href={`/admin/people/${t.person.id}`}>{displayName(t.person)}</Link> : <span className="font-semibold">{t.firstName} {t.lastName}</span>}
                {!t.person && <span className="text-xs text-ink-2"> · added to the people register on approval</span>}
                {t.source && <><br /><span className="text-xs text-ink-2">{t.source}</span></>}
                {t.notes && <><br /><span className="text-xs text-ink-2">{t.notes}</span></>}
              </td>
              <td><Link className="link" href={`/admin/teams/${t.team.id}`}>{t.team.name}</Link></td>
              <td className="num whitespace-nowrap">{t.startYear}–{t.endYear ?? ""}{t.proposalId || t.endedByProposalId ? <><br /><span className="text-xs text-ink-2">in this universe</span></> : null}</td>
              <td><Pill tone={TONE[t.status]}>{t.status.toLowerCase()}</Pill></td>
              <td>
                <div className="flex gap-2 justify-end">
                  {t.status !== "APPROVED" && <ActionButton action={decideTenureAction.bind(null, t.id, "APPROVED")} label="Approve" variant="primary" />}
                  {t.status !== "REJECTED" && !t.proposalId && <ActionButton action={decideTenureAction.bind(null, t.id, "REJECTED")} label="Reject" variant="secondary" />}
                  {!t.proposalId && !t.endedByProposalId && <ActionButton action={deleteTenureAction.bind(null, t.id)} label="Delete" confirm="Delete this pairing from the register?" />}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <section className="max-w-3xl">
        <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Add a pairing</h2>
        <p className="text-sm mb-3">A real crew chief from the people register (add the person there first). One you add here is approved.</p>
        <AdminForm action={createTenureAction} submitLabel="Add">
          <FieldRow>
            <Select name="personId" label="Crew chief" required placeholder="—" options={people.map((p) => ({ value: p.id, label: displayName(p) }))} />
            <Select name="teamId" label="Team" required placeholder="—" options={teams.map((t) => ({ value: t.id, label: t.name }))} />
          </FieldRow>
          <FieldRow>
            <NumberField name="startYear" label="First season" required />
            <NumberField name="endYear" label="Last season" hint="Blank = no end." />
          </FieldRow>
          <TextArea name="source" label="Source" rows={2} hint="Where the pairing is documented." />
        </AdminForm>
      </section>
    </>
  );
}
