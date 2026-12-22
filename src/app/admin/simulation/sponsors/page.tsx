import Link from "next/link";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, TextArea, TextField } from "@/components/admin/fields";
import { EmptyRow, Notice, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { SPONSOR_GAIN, SPONSOR_LOSS, STARTER_SPONSORS } from "@/simulation/sponsors";
import { addStarterSponsorsAction, createSponsorAction, decideSponsorAction, deleteSponsorAction } from "../actions";

export const metadata = { title: "Sponsors" };

const TONE = { APPROVED: "ok", PROPOSED: "warn", REJECTED: "muted" } as const;

export default async function SponsorsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const [sponsors, deals, proposals] = await Promise.all([
    db.sponsor.findMany({ orderBy: [{ firstYear: "asc" }, { name: "asc" }], include: { _count: { select: { sponsorships: true } } } }),
    db.teamSponsorship.findMany({ orderBy: [{ startYear: "desc" }], include: { team: { select: { id: true, name: true } }, sponsor: { select: { name: true } } } }),
    db.consequenceProposal.findMany({ where: { kind: "SPONSORSHIP", status: { in: ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"] } }, orderBy: { createdAt: "desc" }, select: { id: true, title: true } }),
  ]);
  const have = new Set(sponsors.map((s) => s.name.toLowerCase()));
  const starterLeft = STARTER_SPONSORS.filter((s) => !have.has(s.name.toLowerCase())).length;
  return (
    <>
      <PageHeader
        title="Sponsors"
        kicker="Simulation Center"
        actions={starterLeft ? <ActionButton action={addStarterSponsorsAction} label={`Add the starter list (${starterLeft})`} variant="secondary" /> : undefined}
      />
      <SavedNotice saved={saved} />
      <div className="mb-4 max-w-3xl">
        <Notice>
          The sponsor register lists real companies that backed racing teams. The simulator only uses sponsors you approve, and only from their first year. After a
          season, the silly season may propose a sponsor leaving a struggling team and an approved sponsor joining a team that did well. Each one waits for your
          approval. Once approved, a new sponsor makes the team&apos;s equipment {SPONSOR_GAIN} points better (out of 100) in later simulations while it stays; losing
          one makes it {SPONSOR_LOSS} points worse for two seasons unless another joins. The starter list comes from commonly documented history: check each one
          before you approve it.
        </Notice>
      </div>

      <table className="agate mb-8" aria-label="Sponsor register">
        <thead><tr><th>Sponsor</th><th>Years</th><th>Status</th><th>Teams backed</th><th></th></tr></thead>
        <tbody>
          {sponsors.length === 0 && <EmptyRow cols={5}>No sponsors yet. Add the starter list, or add one below.</EmptyRow>}
          {sponsors.map((s) => (
            <tr key={s.id}>
              <td>
                <span className="font-semibold">{s.name}</span>
                {s.industry && <span className="text-xs text-ink-2"> · {s.industry}</span>}
                {s.source && <><br /><span className="text-xs text-ink-2">{s.source}</span></>}
              </td>
              <td className="num whitespace-nowrap">{s.firstYear}–{s.lastYear ?? ""}</td>
              <td><Pill tone={TONE[s.status]}>{s.status.toLowerCase()}</Pill></td>
              <td className="num">{s._count.sponsorships}</td>
              <td>
                <div className="flex gap-2 justify-end">
                  {s.status !== "APPROVED" && <ActionButton action={decideSponsorAction.bind(null, s.id, "APPROVED")} label="Approve" variant="primary" />}
                  {s.status !== "REJECTED" && <ActionButton action={decideSponsorAction.bind(null, s.id, "REJECTED")} label="Reject" variant="secondary" />}
                  {s._count.sponsorships === 0 && <ActionButton action={deleteSponsorAction.bind(null, s.id)} label="Delete" confirm={`Delete ${s.name} from the register?`} />}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <section className="max-w-3xl mb-8">
        <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Add a sponsor</h2>
        <p className="text-sm mb-3">A real company only. One you add here is approved.</p>
        <AdminForm action={createSponsorAction} submitLabel="Add">
          <FieldRow>
            <TextField name="name" label="Name" required />
            <TextField name="industry" label="Industry" />
          </FieldRow>
          <FieldRow>
            <NumberField name="firstYear" label="First year as a team sponsor" required />
            <NumberField name="lastYear" label="Last year" hint="Blank = no end." />
          </FieldRow>
          <TextArea name="source" label="Source" rows={2} hint="Where its years as a team sponsor are documented." />
        </AdminForm>
      </section>

      {proposals.length > 0 && (
        <section className="max-w-3xl mb-8">
          <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Waiting for your decision</h2>
          <ul className="list-disc pl-5 text-sm">
            {proposals.map((p) => <li key={p.id}><Link className="link" href={`/admin/simulation/consequences/${p.id}`}>{p.title}</Link></li>)}
          </ul>
        </section>
      )}

      <section className="max-w-3xl">
        <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Team sponsorships</h2>
        <table className="agate" aria-label="Team sponsorships">
          <thead><tr><th>Team</th><th>Sponsor</th><th>Years</th><th></th></tr></thead>
          <tbody>
            {deals.length === 0 && <EmptyRow cols={4}>None yet.</EmptyRow>}
            {deals.map((d) => (
              <tr key={d.id}>
                <td><Link className="link" href={`/admin/teams/${d.team.id}`}>{d.team.name}</Link></td>
                <td>{d.sponsor.name}</td>
                <td className="num whitespace-nowrap">{d.startYear}–{d.endYear ?? ""}</td>
                <td className="text-xs text-ink-2">{d.proposalId || d.endedByProposalId ? "in this universe" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
