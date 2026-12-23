import Link from "next/link";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, TextArea, TextField } from "@/components/admin/fields";
import { EmptyRow, Notice, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { starterSponsorsLeft } from "@/domain/sponsors";
import { SPONSOR_GAIN, SPONSOR_LOSS } from "@/simulation/sponsors";
import { addStarterSponsorsAction, approveAllSponsorsAction, createSponsorAction, decideSponsorAction, deleteSponsorAction } from "../actions";

export const metadata = { title: "Sponsors" };

const TONE = { APPROVED: "ok", PROPOSED: "warn", REJECTED: "muted" } as const;

const SHOWN = 300;
const STATUSES = ["PROPOSED", "APPROVED", "REJECTED"] as const;

export default async function SponsorsPage({ searchParams }: { searchParams: Promise<{ saved?: string; q?: string; status?: string }> }) {
  const { saved, q, status: statusParam } = await searchParams;
  const status = STATUSES.find((s) => s === statusParam);
  const where = { ...(status ? { status } : {}), ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}) };
  const [sponsors, matching, counts, starterLeft, deals, proposals] = await Promise.all([
    db.sponsor.findMany({ where, orderBy: [{ firstYear: "asc" }, { name: "asc" }], take: SHOWN, include: { _count: { select: { sponsorships: true } } } }),
    db.sponsor.count({ where }),
    db.sponsor.groupBy({ by: ["status"], _count: { _all: true } }),
    starterSponsorsLeft().then((l) => l.length),
    db.teamSponsorship.findMany({ orderBy: [{ startYear: "desc" }], include: { team: { select: { id: true, name: true } }, sponsor: { select: { name: true } } } }),
    db.consequenceProposal.findMany({ where: { kind: "SPONSORSHIP", status: { in: ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"] } }, orderBy: { createdAt: "desc" }, select: { id: true, title: true } }),
  ]);
  const count = (s: (typeof STATUSES)[number]) => counts.find((c) => c.status === s)?._count._all ?? 0;
  const link = (over: { q?: string; status?: string }) => {
    const p = new URLSearchParams();
    const next = { q, status, ...over };
    if (next.q) p.set("q", next.q);
    if (next.status) p.set("status", next.status);
    const s = p.toString();
    return `/admin/simulation/sponsors${s ? `?${s}` : ""}`;
  };
  return (
    <>
      <PageHeader
        title="Sponsors"
        kicker="Simulation Center"
        actions={
          <div className="flex gap-2">
            {starterLeft > 0 && <ActionButton action={addStarterSponsorsAction} label={`Add the starter list (${starterLeft})`} variant="secondary" />}
            {count("PROPOSED") > 0 && (
              <ActionButton action={approveAllSponsorsAction} label={`Approve all proposed (${count("PROPOSED")})`} variant="primary" confirm={`Approve all ${count("PROPOSED")} proposed sponsors? The simulator may then use each of them from its first year.`} />
            )}
          </div>
        }
      />
      <SavedNotice saved={saved} />
      <div className="mb-4 max-w-3xl">
        <Notice>
          The sponsor register lists real companies that backed racing teams. The simulator only uses sponsors you approve, and only from their first year. After a
          season, the silly season may propose a sponsor leaving a struggling team and an approved sponsor joining a team that did well. Each one waits for your
          approval. Once approved, a new sponsor makes the team&apos;s equipment {SPONSOR_GAIN} points better (out of 100) in later simulations while it stays; losing
          one makes it {SPONSOR_LOSS} points worse for two seasons unless another joins. The starter list is ten hand-checked sponsors plus companies that
          Wikipedia&apos;s NASCAR team, driver and season articles name as a car&apos;s sponsor, each with the earliest year found and the sentence it came from. It is
          not every sponsor there has ever been: check them, reject the wrong ones, or approve them all at once.
        </Notice>
      </div>

      <form className="flex flex-wrap gap-3 items-end mb-3" action="/admin/simulation/sponsors">
        <label className="text-sm">Name <input className="field-input py-0.5! w-56! ml-1" name="q" defaultValue={q ?? ""} /></label>
        {status && <input type="hidden" name="status" value={status} />}
        <button className="btn btn-secondary btn-sm" type="submit">Search</button>
        <span className="text-sm">
          <Link className={!status ? "font-semibold" : "link"} href={link({ status: "" })}>All ({count("PROPOSED") + count("APPROVED") + count("REJECTED")})</Link>
          {STATUSES.map((s) => (
            <span key={s}> · <Link className={status === s ? "font-semibold" : "link"} href={link({ status: s })}>{s.toLowerCase()} ({count(s)})</Link></span>
          ))}
        </span>
      </form>
      {matching > SHOWN && <p className="text-sm mb-2">Showing the first {SHOWN} of {matching}: search by name to find others.</p>}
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
