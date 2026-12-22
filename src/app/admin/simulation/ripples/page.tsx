import Link from "next/link";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, Select, TextArea } from "@/components/admin/fields";
import { EmptyRow, Notice, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { displayName, sortName } from "@/lib/format";
import { STARTER_FAMILY_LINKS, type RippleOption } from "@/simulation/ripples";
import { addStarterLinksAction, createPersonLinkAction, decidePersonLinkAction, decideRippleAction, deletePersonLinkAction, scanRipplesAction } from "../actions";

export const metadata = { title: "Ripple Effects" };

const LINK = { PARENT_OF: "is the parent of", SIBLING_OF: "is a sibling of", SPOUSE_OF: "is the spouse of" } as const;
const TONE = { APPROVED: "ok", PROPOSED: "warn", REJECTED: "muted" } as const;
const nameSel = { id: true, slug: true, firstName: true, lastName: true, suffix: true } as const;

export default async function RipplesPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const [open, decided, links, people] = await Promise.all([
    db.rippleQuestion.findMany({ where: { status: "OPEN" }, orderBy: [{ year: "asc" }, { createdAt: "asc" }], include: { causePerson: { select: nameSel } } }),
    db.rippleQuestion.findMany({ where: { status: "RESOLVED" }, orderBy: { decidedAt: "desc" }, take: 50, include: { causePerson: { select: nameSel } } }),
    db.personLink.findMany({ orderBy: { createdAt: "asc" }, include: { personA: { select: nameSel }, personB: { select: nameSel } } }),
    db.person.findMany({ select: nameSel, orderBy: [{ lastName: "asc" }, { firstName: "asc" }] }),
  ]);
  const slugs = new Set(people.map((p) => p.slug));
  const linked = new Set(links.flatMap((l) => [`${l.personA.slug}|${l.personB.slug}`, `${l.personB.slug}|${l.personA.slug}`]));
  const starterLeft = STARTER_FAMILY_LINKS.filter((l) => slugs.has(l.a) && slugs.has(l.b) && !linked.has(`${l.a}|${l.b}`)).length;
  const everyone = people.map((p) => ({ value: p.id, label: sortName(p) }));
  return (
    <>
      <PageHeader title="Ripple Effects" kicker="Simulation Center" actions={<ActionButton action={scanRipplesAction} label="Look for ripple effects of deaths" variant="secondary" />} />
      <SavedNotice saved={saved} />
      <div className="mb-6 max-w-3xl">
        <Notice>
          When you approve a simulated death, the simulator follows the driver&apos;s documented connections: the teams the driver owned and the family members in
          the register below. For each, it asks what changes, and you choose: nothing is decided for you. A question bears on the season its effect falls in (a
          son&apos;s debut may be years later); a season cannot be approved while its questions are open. Each option you choose that changes something is approved
          as a proposal, with its news article.
        </Notice>
      </div>

      <section className="max-w-4xl mb-10">
        <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Waiting for your decision</h2>
        {open.length === 0 && <p className="text-sm text-ink-2">No open questions.</p>}
        <div className="space-y-4">
          {open.map((q) => {
            const options = q.options as unknown as RippleOption[];
            return (
              <div key={q.id} className="border border-rule p-4 bg-paper">
                <div className="text-xs display tracking-wider text-ink-2 mb-1">
                  {q.year} season · after the death of {q.causePerson ? <Link className="link" href={`/admin/people/${q.causePerson.id}`}>{displayName(q.causePerson)}</Link> : "a driver"} ({q.causeYear})
                </div>
                <h3 className="font-semibold mb-1">{q.title}</h3>
                <p className="text-sm mb-3">{q.connection}</p>
                <AdminForm action={decideRippleAction.bind(null, q.id)} submitLabel="Decide">
                  <Select name="option" label="What happens" required options={options.map((o) => ({ value: o.key, label: o.label }))} />
                  <TextArea name="note" label="Note" rows={1} />
                </AdminForm>
              </div>
            );
          })}
        </div>
      </section>

      {decided.length > 0 && (
        <section className="max-w-4xl mb-10">
          <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Decided</h2>
          <table className="agate" aria-label="Decided ripple effects">
            <thead><tr><th>Season</th><th>Question</th><th>Chosen</th></tr></thead>
            <tbody>
              {decided.map((q) => (
                <tr key={q.id}>
                  <td className="num">{q.year}</td>
                  <td>{q.title}</td>
                  <td className="text-sm">
                    {(q.options as unknown as RippleOption[]).find((o) => o.key === q.chosenKey)?.label ?? q.chosenKey}
                    {q.resultProposalId && <> · <Link className="link" href={`/admin/simulation/consequences/${q.resultProposalId}`}>proposal</Link></>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="max-w-4xl" id="family">
        <div className="flex items-end justify-between border-b-2 border-ink mb-3">
          <h2 className="display text-xl font-bold">Family register</h2>
          {starterLeft > 0 && <div className="mb-1"><ActionButton action={addStarterLinksAction} label={`Add documented racing families (${starterLeft})`} variant="secondary" /></div>}
        </div>
        <p className="text-sm mb-3">Documented family connections between real people. Ripple effects only follow approved ones. The suggested ones are well known; check each before approving.</p>
        <table className="agate mb-6" aria-label="Family register">
          <thead><tr><th>Connection</th><th>Source</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {links.length === 0 && <EmptyRow cols={4}>No family links yet.</EmptyRow>}
            {links.map((l) => (
              <tr key={l.id}>
                <td>
                  <Link className="link" href={`/admin/people/${l.personA.id}`}>{displayName(l.personA)}</Link> {LINK[l.type]}{" "}
                  <Link className="link" href={`/admin/people/${l.personB.id}`}>{displayName(l.personB)}</Link>
                </td>
                <td className="text-xs text-ink-2">{l.source}</td>
                <td><Pill tone={TONE[l.status]}>{l.status.toLowerCase()}</Pill></td>
                <td>
                  <div className="flex gap-2 justify-end">
                    {l.status !== "APPROVED" && <ActionButton action={decidePersonLinkAction.bind(null, l.id, "APPROVED")} label="Approve" variant="primary" />}
                    {l.status !== "REJECTED" && <ActionButton action={decidePersonLinkAction.bind(null, l.id, "REJECTED")} label="Reject" variant="secondary" />}
                    <ActionButton action={deletePersonLinkAction.bind(null, l.id)} label="Delete" confirm="Delete this family link?" />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3 className="display font-bold mb-2">Add a family link</h3>
        <AdminForm action={createPersonLinkAction} submitLabel="Add">
          <FieldRow>
            <Select name="personAId" label="Person" required placeholder="—" options={everyone} />
            <Select name="type" label="Connection" required options={[{ value: "PARENT_OF", label: "is the parent of" }, { value: "SIBLING_OF", label: "is a sibling of" }, { value: "SPOUSE_OF", label: "is the spouse of" }]} />
            <Select name="personBId" label="Person" required placeholder="—" options={everyone} />
          </FieldRow>
          <TextArea name="source" label="Source" rows={1} hint="Where the connection is documented." />
        </AdminForm>
      </section>
    </>
  );
}
