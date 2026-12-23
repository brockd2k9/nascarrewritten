import Link from "next/link";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, Select, TextArea } from "@/components/admin/fields";
import { EmptyRow, Notice, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { starterLeft } from "@/domain/crew-chiefs";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { CHIEF_MAX, CHIEF_MIN, CHIEF_MIN_STARTS } from "@/simulation/crew-chiefs";
import { addStarterCrewChiefsAction, approveAllTenuresAction, createTenureAction, decideTenureAction, deleteTenureAction } from "../actions";

export const metadata = { title: "Crew Chiefs" };

const TONE = { APPROVED: "ok", PROPOSED: "warn", REJECTED: "muted" } as const;

const STATUSES = ["PROPOSED", "APPROVED", "REJECTED"] as const;
const PAGE = "/admin/simulation/crew-chiefs";
const SHOWN = 400;

export default async function CrewChiefsPage({ searchParams }: { searchParams: Promise<{ saved?: string; q?: string; year?: string; status?: string }> }) {
  const { saved, q: qParam, year: yearParam, status: statusParam } = await searchParams;
  const status = STATUSES.find((s) => s === statusParam);
  const q = qParam?.trim() ?? "";
  const year = /^\d{4}$/.test(yearParam ?? "") ? Number(yearParam) : null;
  // Every word must be in the crew chief's or the team's name.
  const where: Prisma.CrewChiefTenureWhereInput = {
    ...(status ? { status } : {}),
    AND: [
      ...q.split(/\s+/).filter(Boolean).map((w) => {
        const has = { contains: w, mode: "insensitive" as const };
        return { OR: [{ firstName: has }, { lastName: has }, { person: { OR: [{ firstName: has }, { lastName: has }] } }, { team: { name: has } }] };
      }),
      ...(year ? [{ startYear: { lte: year }, OR: [{ endYear: null }, { endYear: { gte: year } }] }] : []),
    ],
  };
  const [counts, matching, tenures, proposals, people, teams, starter] = await Promise.all([
    db.crewChiefTenure.groupBy({ by: ["status"], _count: { _all: true } }),
    db.crewChiefTenure.count({ where }),
    db.crewChiefTenure.findMany({
      where,
      take: SHOWN,
      orderBy: [{ startYear: "asc" }, { createdAt: "asc" }],
      include: { team: { select: { id: true, name: true } }, person: { select: { id: true, firstName: true, lastName: true, suffix: true } } },
    }),
    db.consequenceProposal.findMany({ where: { kind: "CREW_CHIEF_CHANGE", status: { in: ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"] } }, orderBy: { createdAt: "desc" }, select: { id: true, title: true } }),
    db.person.findMany({ select: { id: true, firstName: true, lastName: true, suffix: true }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }] }),
    db.team.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    starterLeft(),
  ]);
  const count = (s: (typeof STATUSES)[number]) => counts.find((c) => c.status === s)?._count._all ?? 0;
  const link = (next?: string) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (year) p.set("year", String(year));
    if (next) p.set("status", next);
    return p.size ? `${PAGE}?${p}` : PAGE;
  };
  return (
    <>
      <PageHeader
        title="Crew Chiefs"
        kicker="Simulation Center"
        actions={
          <div className="flex flex-wrap gap-2">
            {starter.add.length > 0 && <ActionButton action={addStarterCrewChiefsAction} label={`Add the starter list (${starter.add.length})`} variant="secondary" />}
            {count("PROPOSED") > 0 && (
              <ActionButton action={approveAllTenuresAction} label={`Approve all proposed (${count("PROPOSED")})`} variant="primary" confirm={`Approve all ${count("PROPOSED")} proposed pairings? Crew chiefs not yet in the people register are added to it.`} />
            )}
          </div>
        }
      />
      <SavedNotice saved={saved} />
      <div className="mb-4 max-w-3xl">
        <Notice>
          The crew chief register lists real crew chiefs and the teams and seasons they worked for. The simulator only uses pairings you approve. The starter
          list comes from Wikipedia, and each row gives its source. It is fullest for 1978–1991; before that Wikipedia names few crew chiefs, so only the
          documented ones are here. Check them, reject the wrong ones, or approve them all at once. A crew chief not yet in the people register is added only
          when you approve. After a season, the silly season may propose a crew chief leaving a team after a poor season (sometimes hired by a team that did
          well and has none on record), and a free crew chief joining a team. You can propose your own on the Silly Season page. Each waits for your approval.
          A crew chief&apos;s rating comes from the top-five finishes of his teams in this universe over the three seasons before (at least {CHIEF_MIN_STARTS}{" "}
          starts): from {CHIEF_MIN} to +{CHIEF_MAX} preparation points (setup and pit work, out of 100). A team he joins in this universe gains it; a team he
          leaves early loses it.
          {starter.noTeam > 0 && ` ${starter.noTeam} pairings in the starter list are left out because their team is not in the register.`}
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

      <form className="flex flex-wrap gap-3 items-end mb-3" action={PAGE}>
        <label className="text-sm">Crew chief or team <input className="field-input py-0.5! w-56! ml-1" name="q" defaultValue={q} /></label>
        <label className="text-sm">Season <input className="field-input py-0.5! w-20! ml-1" name="year" inputMode="numeric" defaultValue={year ?? ""} /></label>
        {status && <input type="hidden" name="status" value={status} />}
        <button className="btn btn-secondary btn-sm" type="submit">Search</button>
        <span className="text-sm">
          <Link className={!status ? "font-semibold" : "link"} href={link()}>All ({count("PROPOSED") + count("APPROVED") + count("REJECTED")})</Link>
          {STATUSES.map((s) => (
            <span key={s}> · <Link className={status === s ? "font-semibold" : "link"} href={link(s)}>{s.toLowerCase()} ({count(s)})</Link></span>
          ))}
        </span>
      </form>
      {matching > tenures.length && <p className="text-sm mb-2">Showing the first {tenures.length} of {matching}. Search to narrow the list.</p>}

      <div className="overflow-x-auto">
      <table className="agate mb-8" aria-label="Crew chief register">
        <thead><tr><th>Crew chief</th><th>Team</th><th>Years</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {tenures.length === 0 && <EmptyRow cols={5}>{q || year || status ? "No pairings match." : "No pairings yet. Add the starter list, or add one below."}</EmptyRow>}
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
      </div>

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
