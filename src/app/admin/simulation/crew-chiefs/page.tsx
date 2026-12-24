import Link from "next/link";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, Select, TextArea } from "@/components/admin/fields";
import { Notice, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { chiefCareers, crewChiefPool, seasonReached, starterLeft, universeJobs } from "@/domain/crew-chiefs";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { CHIEF_MAX, CHIEF_MIN, CHIEF_MIN_STARTS } from "@/simulation/crew-chiefs";
import { addStarterCrewChiefsAction, approveAllTenuresAction, createTenureAction, decideTenureAction, deleteTenureAction, updateTenureAction, workOutHiringsAction } from "../actions";

export const metadata = { title: "Crew Chiefs" };

const TONE = { APPROVED: "ok", PROPOSED: "warn", REJECTED: "muted" } as const;

const STATUSES = ["PROPOSED", "APPROVED", "REJECTED"] as const;
const PAGE = "/admin/simulation/crew-chiefs";

const years = (from: number, to: number | null) => (from === to ? String(from) : `${from}–${to ?? ""}`);

export default async function CrewChiefsPage({ searchParams }: { searchParams: Promise<{ saved?: string; q?: string; year?: string; status?: string; edit?: string }> }) {
  const { saved, q: qParam, year: yearParam, status: statusParam, edit: editId } = await searchParams;
  const status = STATUSES.find((s) => s === statusParam);
  const q = qParam?.trim() ?? "";
  const year = /^\d{4}$/.test(yearParam ?? "") ? Number(yearParam) : null;
  const [all, proposals, people, teams, starter, careerJobs, happening, pool, { reached: lastRun, next }] = await Promise.all([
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
    crewChiefPool(db),
    seasonReached(db),
  ]);
  const reached = lastRun ?? 0;
  const count = (s: (typeof STATUSES)[number]) => all.filter((t) => t.status === s).length;
  // Each crew chief once, with every job, and those without one; every word searched must be in his name or a team's.
  const careers = new Map(careerJobs.map((c) => [c.tenureId, c]));
  const stands = new Map(happening.map((t) => [t.id, t]));
  const byChief = new Map<string, typeof all>();
  for (const t of all) {
    const key = t.person?.slug ?? t.personSlug ?? t.id;
    byChief.set(key, [...(byChief.get(key) ?? []), t]);
  }
  const around = pool.filter((p) => byChief.has(p.slug) || p.from == null || p.from <= (next ?? 0));
  const later = pool.filter((p) => !around.includes(p));
  const inPool = new Set(pool.map((p) => p.slug));
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const chiefs = [...around.map((p) => ({ key: p.slug, person: p })), ...[...byChief.keys()].filter((k) => !inPool.has(k)).map((key) => ({ key, person: byChief.get(key)!.find((t) => t.person)?.person ?? null }))]
    .map(({ key, person }) => {
      const jobs = byChief.get(key) ?? [];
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
    .filter((c) => {
      const some = (ok: (t: (typeof all)[number]) => boolean) => c.jobs.some(ok);
      return words.every((w) => c.name.toLowerCase().includes(w) || some((t) => t.team.name.toLowerCase().includes(w))) && (!status || some((t) => t.status === status)) && (!year || some((t) => t.startYear <= year && ((stands.get(t.id) ?? t).endYear ?? Infinity) >= year));
    })
    .sort((a, b) => a.sort.localeCompare(b.sort));
  const edit = all.find((t) => t.id === editId && !t.proposalId && !t.endedByProposalId);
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
            {starter.length > 0 && <ActionButton action={addStarterCrewChiefsAction} label={`Add the crew chiefs (${starter.length})`} variant="secondary" />}
            {pool.length > 0 && next != null && <ActionButton action={workOutHiringsAction} label={all.some((t) => t.hired && t.status === "PROPOSED") ? "Work out hirings again" : "Work out hirings"} variant="secondary" />}
            {count("PROPOSED") > 0 && (
              <ActionButton action={approveAllTenuresAction} label={`Approve all proposed (${count("PROPOSED")})`} variant="primary" confirm={`Approve all ${count("PROPOSED")} proposed jobs?`} />
            )}
          </div>
        }
      />
      <SavedNotice saved={saved} />
      <div className="mb-4 max-w-3xl">
        <Notice>
          Nobody has a team from real life. Real crew chiefs are a pool of free people, and teams hire from it season by season: the teams that did best choose first and
          prefer crew chiefs whose cars ran well in this universe. Poor seasons cost jobs, and long careers end. &quot;Work out hirings&quot; does this from the first season up to
          {next ? ` ${next}` : " the season to come"}, around the jobs you have already approved, and the silly season does it each year. Nothing counts until you approve it, and
          working it out again gives a different result for the jobs still proposed. You can change any job, or place someone yourself. Before the 1960s few real crew chiefs
          are known, so many teams have none. A crew chief who comes from another team brings {CHIEF_MIN} to +{CHIEF_MAX} preparation points (setup and pit work, out of 100), from
          his cars&apos; top-five finishes there over the three seasons before (at least {CHIEF_MIN_STARTS} starts).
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

      {edit && (
        <section className="max-w-3xl mb-8 border border-rule p-4" aria-label="Change a job">
          <h2 className="display text-xl font-bold mb-3">Change this job</h2>
          <AdminForm key={edit.id} action={updateTenureAction.bind(null, edit.id)} submitLabel="Save and approve">
            <TenureFields people={pool} teams={teams} value={edit} />
          </AdminForm>
          <p className="text-sm mt-2"><Link className="link" href={link(status)}>Cancel</Link></p>
        </section>
      )}

      <ul className="mb-8 border-t border-rule" aria-label="Crew chief register">
        {chiefs.length === 0 && <li className="py-4 text-sm italic text-ink-2">{q || year || status ? "No crew chiefs match." : "No crew chiefs yet. Add the crew chiefs, or place someone below."}</li>}
        {chiefs.map((c) => (
          <li key={c.key} className="border-b border-rule py-3 md:grid md:grid-cols-[14rem_1fr] md:gap-4">
            <div className="mb-1">
              {c.person ? <Link className="link font-semibold" href={`/admin/people/${c.person.id}`}>{c.name}</Link> : <span className="font-semibold">{c.name}</span>}
              <div className="text-xs text-ink-2">
                {c.career.length ? `Career ${years(c.from, c.to)}` : "No seasons yet"}
                              </div>
            </div>
            <ul className="space-y-1">
              {c.jobs.length === 0 && <li className="text-sm text-ink-2">Free: no team has hired him</li>}
              {c.jobs.map((t) => {
                const done = careers.get(t.id);
                const job = stands.get(t.id);
                const fixed = Boolean(t.proposalId || t.endedByProposalId);
                return (
                  <li key={t.id} className="flex flex-wrap items-start gap-x-3 gap-y-1">
                    <span className="num text-sm w-24 shrink-0">{done ? years(done.from, done.to) : years(t.startYear, job ? job.endYear : t.endYear)}</span>
                    <span className="grow basis-48 text-sm">
                      <Link className="link font-semibold" href={`/admin/teams/${t.team.id}`}>{t.team.name}</Link>
                      <span className="block text-xs text-ink-2">
                        {done && <>{done.starts} starts, {done.wins} wins, {done.top5} top fives. </>}
                        {t.status === "APPROVED" && (job?.endYear == null || job.endYear > reached ? (done ? "Still there." : "") : done ? `Left after ${job.endYear}.` : "No results.")}
                        {t.source && !t.personSlug && ` ${t.source}`}
                      </span>
                    </span>
                    <Pill tone={TONE[t.status]}>{t.status.toLowerCase()}</Pill>
                    <span className="flex gap-2">
                      {t.status !== "APPROVED" && <ActionButton action={decideTenureAction.bind(null, t.id, "APPROVED")} label="Approve" variant="primary" />}
                      {t.status !== "REJECTED" && !t.proposalId && <ActionButton action={decideTenureAction.bind(null, t.id, "REJECTED")} label="Reject" variant="secondary" />}
                      {!fixed && <Link className="btn btn-secondary btn-sm" href={`${link(status)}${link(status).includes("?") ? "&" : "?"}edit=${t.id}`}>Change</Link>}
                      {!fixed && <ActionButton action={deleteTenureAction.bind(null, t.id)} label="Delete" confirm={`Delete ${c.name} at ${t.team.name} from the register?`} />}
                    </span>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
      {later.length > 0 && !q && !year && !status && (
        <details className="mb-8 max-w-3xl text-sm">
          <summary className="cursor-pointer">{later.length} more crew chiefs are not old enough yet and join the pool in later seasons</summary>
          <p className="py-2 text-ink-2">{later.map(displayName).join(", ")}</p>
        </details>
      )}

      <section className="max-w-3xl">
        <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Place a crew chief</h2>
        <p className="text-sm mb-3">Any real person from the people register. A job you add here is approved.</p>
        <AdminForm action={createTenureAction} submitLabel="Add">
          <TenureFields people={people} teams={teams} />
        </AdminForm>
      </section>
    </>
  );
}

type Named = { id: string; firstName: string; lastName: string; suffix: string | null };
function TenureFields({ people, teams, value }: { people: Named[]; teams: { id: string; name: string }[]; value?: { personId: string | null; teamId: string; startYear: number; endYear: number | null; source: string | null } }) {
  return (
    <>
      <FieldRow>
        <Select name="personId" label="Crew chief" required placeholder="—" defaultValue={value?.personId} options={people.map((p) => ({ value: p.id, label: displayName(p) }))} />
        <Select name="teamId" label="Team" required placeholder="—" defaultValue={value?.teamId} options={teams.map((t) => ({ value: t.id, label: t.name }))} />
      </FieldRow>
      <FieldRow>
        <NumberField name="startYear" label="First season" required defaultValue={value?.startYear} />
        <NumberField name="endYear" label="Last season" hint="Blank = until he moves." defaultValue={value?.endYear} />
      </FieldRow>
      <TextArea name="source" label="Note" rows={2} defaultValue={value?.source} />
    </>
  );
}
