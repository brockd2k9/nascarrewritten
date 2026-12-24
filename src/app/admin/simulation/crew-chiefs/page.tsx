import Link from "next/link";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, Select, TextArea } from "@/components/admin/fields";
import { EmptyRow, Notice, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { chiefCareers, starterLeft, universeJobs } from "@/domain/crew-chiefs";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { CHIEF_MAX, CHIEF_MIN, CHIEF_MIN_STARTS } from "@/simulation/crew-chiefs";
import { addStarterCrewChiefsAction, approveAllTenuresAction, createTenureAction, decideTenureAction, deleteTenureAction, updateTenureAction } from "../actions";

export const metadata = { title: "Crew Chiefs" };

const TONE = { APPROVED: "ok", PROPOSED: "warn", REJECTED: "muted" } as const;

const STATUSES = ["PROPOSED", "APPROVED", "REJECTED"] as const;
const PAGE = "/admin/simulation/crew-chiefs";

const years = (from: number, to: number | null) => (from === to ? String(from) : `${from}–${to ?? ""}`);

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
  const [counts, matching, all, proposals, people, teams, starter, careerJobs, happening, lastRun] = await Promise.all([
    db.crewChiefTenure.groupBy({ by: ["status"], _count: { _all: true } }),
    db.crewChiefTenure.findMany({ where, select: { id: true } }),
    db.crewChiefTenure.findMany({
      orderBy: [{ startYear: "asc" }, { createdAt: "asc" }],
      include: { team: { select: { id: true, name: true } }, person: { select: { id: true, slug: true, firstName: true, lastName: true, suffix: true } } },
    }),
    db.consequenceProposal.findMany({ where: { kind: "CREW_CHIEF_CHANGE", status: { in: ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"] } }, orderBy: { createdAt: "desc" }, select: { id: true, title: true } }),
    db.person.findMany({ select: { id: true, firstName: true, lastName: true, suffix: true }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }] }),
    db.team.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    starterLeft(),
    chiefCareers(db),
    universeJobs(db),
    db.season.findFirst({ where: { series: { isPremier: true }, races: { some: { resultsState: "PUBLISHED" } } }, orderBy: { year: "desc" }, select: { year: true } }),
  ]);
  const reached = lastRun?.year ?? 0;
  const count = (s: (typeof STATUSES)[number]) => counts.find((c) => c.status === s)?._count._all ?? 0;
  // Each crew chief once, with every job; a search keeps those with a matching job.
  const careers = new Map(careerJobs.map((c) => [c.tenureId, c]));
  const stands = new Set(happening.map((t) => t.id));
  const hits = new Set(matching.map((m) => m.id));
  const byChief = new Map<string, typeof all>();
  for (const t of all) {
    const key = t.person?.slug ?? t.personSlug ?? t.id;
    byChief.set(key, [...(byChief.get(key) ?? []), t]);
  }
  const chiefs = [...byChief]
    .filter(([, jobs]) => jobs.some((t) => hits.has(t.id)))
    .map(([key, jobs]) => {
      const person = jobs.find((t) => t.person)?.person ?? null;
      const career = jobs.map((t) => careers.get(t.id)).filter((c) => c != null);
      return {
        key,
        person,
        jobs,
        name: person ? displayName(person) : `${jobs[0]!.firstName} ${jobs[0]!.lastName}`,
        sort: person ? `${person.lastName} ${person.firstName}` : `${jobs[0]!.lastName} ${jobs[0]!.firstName}`,
        career,
        from: Math.min(...career.map((c) => c.from)),
        to: Math.max(...career.map((c) => c.to)),
      };
    })
    .sort((a, b) => a.sort.localeCompare(b.sort));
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
          A crew chief&apos;s career is what has happened in this universe: the seasons already run, with his cars&apos; results. A job you approve goes in back to its
          start if those seasons are already run. The real-life years are only the starting point for seasons still to come. If he moves in this universe, the
          real-life jobs that would have started while he is with that team do not happen; the same goes for a job at a team that has closed. The simulator only
          uses jobs you approve. The starter list comes from Wikipedia and the NASCAR Hall of Fame and has gaps, most of all before 1978. {lastRun ? `Seasons with results so far go up to ${lastRun.year}. ` : "No season has results yet. "}
          After a season, the silly season may propose a crew chief leaving a team after a poor season (sometimes hired by a team that did
          well and has none on record), and a free crew chief joining a team. You can propose your own on the Silly Season page. Each waits for your approval.
          A crew chief&apos;s rating comes from the top-five finishes of his teams in this universe over the three seasons before (at least {CHIEF_MIN_STARTS}{" "}
          starts): from {CHIEF_MIN} to +{CHIEF_MAX} preparation points (setup and pit work, out of 100). A team he joins in this universe gains it; a team he
          leaves early loses it.
          {starter.noTeam > 0 && ` ${starter.noTeam} jobs in the starter list are left out because their team is not in the register.`}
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
      <p className="text-sm mb-2">{chiefs.length} crew chief{chiefs.length === 1 ? "" : "s"}, {chiefs.reduce((n, c) => n + c.jobs.length, 0)} jobs</p>

      <ul className="mb-8 border-t border-rule" aria-label="Crew chief register">
        {chiefs.length === 0 && <li className="py-4 text-sm italic text-ink-2">{q || year || status ? "No crew chiefs match." : "No crew chiefs yet. Add the starter list, or add one below."}</li>}
        {chiefs.map((c) => (
          <li key={c.key} className="border-b border-rule py-3 md:grid md:grid-cols-[14rem_1fr] md:gap-4">
            <div className="mb-1">
              {c.person ? <Link className="link font-semibold" href={`/admin/people/${c.person.id}`}>{c.name}</Link> : <span className="font-semibold">{c.name}</span>}
              <div className="text-xs text-ink-2">
                {c.career.length ? `Career ${years(c.from, c.to)}` : "No seasons yet"}
                {!c.person && <><br />Added to the people register on approval</>}
              </div>
            </div>
            <ul className="space-y-1">
              {c.jobs.map((t) => {
                const done = careers.get(t.id);
                const plan = t.proposalId ? "In this universe" : t.personSlug ? "Real life" : "You entered";
                const fixed = Boolean(t.proposalId || t.endedByProposalId);
                return (
                  <li key={t.id} className="flex flex-wrap items-start gap-x-3 gap-y-1">
                    <span className="num text-sm w-24 shrink-0">{done ? years(done.from, done.to) : "—"}</span>
                    <details className="grow basis-48 text-sm">
                      <summary className="cursor-pointer"><span className="font-semibold">{t.team.name}</span>
                        <span className="block text-xs text-ink-2">
                          {done && <>{done.starts} starts, {done.wins} wins, {done.top5} top fives. </>}
                          {t.status === "APPROVED" && !stands.has(t.id) ? "Does not happen here: he or the team had moved on by then." : `${plan}: ${years(t.startYear, t.endYear)}${done || t.status !== "APPROVED" ? "" : t.startYear > reached ? ", still to come" : ", no results yet"}`}
                        </span>
                      </summary>
                      <div className="py-2 max-w-xl">
                        {t.source && <p className="text-xs text-ink-2 mb-1">{t.source}</p>}
                        {t.notes && <p className="text-xs text-ink-2 mb-1">{t.notes}</p>}
                        <p className="mb-2"><Link className="link" href={`/admin/teams/${t.team.id}`}>Open the team</Link></p>
                        {!fixed && (
                          <AdminForm action={updateTenureAction.bind(null, t.id)} submitLabel="Save years" compact>
                            <FieldRow>
                              <NumberField name="startYear" label="First planned season" required defaultValue={t.startYear} />
                              <NumberField name="endYear" label="Last planned season" hint="Blank = no end." defaultValue={t.endYear} />
                            </FieldRow>
                            <input type="hidden" name="source" value={t.source ?? ""} />
                          </AdminForm>
                        )}
                      </div>
                    </details>
                    <Pill tone={TONE[t.status]}>{t.status.toLowerCase()}</Pill>
                    <span className="flex gap-2">
                      {t.status !== "APPROVED" && <ActionButton action={decideTenureAction.bind(null, t.id, "APPROVED")} label="Approve" variant="primary" />}
                      {t.status !== "REJECTED" && !t.proposalId && <ActionButton action={decideTenureAction.bind(null, t.id, "REJECTED")} label="Reject" variant="secondary" />}
                      {!fixed && <ActionButton action={deleteTenureAction.bind(null, t.id)} label="Delete" confirm={`Delete ${c.name} at ${t.team.name} from the register?`} />}
                    </span>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>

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
