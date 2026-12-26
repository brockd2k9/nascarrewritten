import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { ConfidencePill, DecisionPill, StagePill, StepLegend, StepMark, STORYLINE_KIND_LABEL } from "@/components/admin/canon";
import { Checkbox, FieldRow, Hidden, NumberField, Select, TextArea, TextField } from "@/components/admin/fields";
import { FindingsTable } from "@/components/admin/FindingsTable";
import { Card, Notice, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { ordinal, RULES } from "@/canon/continuity";
import { loadArchiveProgress } from "@/canon/progress";
import type { StepKey } from "@/canon/stages";
import { previewContinuity } from "@/domain/canon";
import { carryForward } from "@/domain/storylines";
import { enumOptions, } from "@/lib/admin-actions";
import { personOptions, teamOptions, manufacturerOptions } from "@/lib/admin-options";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { ARCHIVE_FIRST_YEAR, getUniverse } from "@/lib/universe";
import { CANON_ENUMS, PLAN_POSITIONS } from "@/lib/validation/canon";
import { formatYearList } from "@/lib/validation/entities";
import {
  addPlanItemAction,
  approvePlanAction,
  completeSeasonAction,
  deletePlanItemAction,
  reopenPlanAction,
  reopenSeasonAction,
  runContinuityAction,
  savePlanAction,
  savePlanStandingsAction,
} from "../actions";

export async function generateMetadata({ params }: { params: Promise<{ year: string }> }) {
  return { title: `${(await params).year} Season Workspace` };
}

export default async function SeasonWorkspace({ params, searchParams }: { params: Promise<{ year: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { year: raw } = await params;
  const { saved } = await searchParams;
  const year = Number(raw);
  const u = await getUniverse();
  if (!Number.isInteger(year) || year < ARCHIVE_FIRST_YEAR || year > u.lastCompletedYear) notFound();

  const otherSeries = await db.series.findMany({ where: { isPremier: false, seasons: { some: { year } } }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, shortName: true } });
  const [{ progress, facts }, plan, season, systems, decisions, research, exceptions, check, people, teams, makes, tracks, carry, storylineOpts] = await Promise.all([
    loadArchiveProgress(db, { years: [year] }),
    db.seasonPlan.findUnique({
      where: { year },
      include: {
        pointsSystem: { select: { name: true } },
        standings: { orderBy: { position: "asc" }, include: { series: { select: { id: true, name: true, isPremier: true } }, person: { select: { id: true, firstName: true, lastName: true, suffix: true } } } },
        items: {
          orderBy: [{ kind: "asc" }, { sortOrder: "asc" }],
          include: {
            series: { select: { id: true, shortName: true, name: true } },
            person: { select: { id: true, firstName: true, lastName: true, suffix: true } },
            person2: { select: { id: true, firstName: true, lastName: true, suffix: true } },
            team: { select: { id: true, name: true } },
            manufacturer: { select: { id: true, name: true } },
            track: { select: { id: true, name: true } },
            divergenceNote: { select: { id: true, title: true } },
            storyline: { select: { id: true, title: true } },
          },
        },
        approvedBy: { select: { name: true } },
        completedBy: { select: { name: true } },
      },
    }),
    db.season.findFirst({ where: { year, series: { isPremier: true } }, select: { id: true, isLocked: true, lockReason: true, status: true } }),
    db.pointsSystem.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.divergenceNote.findMany({ where: { OR: [{ year }, { affectedYears: { has: year } }] }, orderBy: { createdAt: "asc" }, select: { id: true, title: true, year: true, decision: true, affectedYears: true } }),
    db.researchReference.findMany({ where: { seasonYear: year }, orderBy: { createdAt: "asc" }, select: { id: true, kind: true, title: true, publisher: true, confidence: true, supports: true } }),
    db.continuityException.findMany({ where: { year }, orderBy: { approvedAt: "asc" }, include: { approvedBy: { select: { name: true } } } }),
    previewContinuity(year, year),
    personOptions(),
    teamOptions(),
    manufacturerOptions(),
    db.track.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    carryForward(year),
    db.storyline.findMany({
      where: { decision: { not: "REJECTED" }, startYear: { lte: year }, OR: [{ endYear: null }, { endYear: { gte: year } }] },
      select: { id: true, title: true, startYear: true },
      orderBy: [{ startYear: "asc" }, { title: "asc" }],
    }),
  ]);
  const p = progress.get(year)!;
  const f = facts.get(year)!;
  const approved = plan?.status === "APPROVED";
  const complete = !!plan?.completedAt;
  const calc = (id: string | null) => (id ? people.find((x) => x.id === id)?.label ?? "Unknown" : "—");
  const peopleOpts = people.map((x) => ({ value: x.id, label: x.label }));
  const yearFindings = check.findings.filter((x) => x.year === year);
  const generalFindings = check.findings.filter((x) => x.year == null);

  const TOOL: Record<StepKey, { href: string; label: string } | null> = {
    canon: { href: "#plan", label: "Season plan" },
    points: season ? { href: `/admin/seasons/${season.id}`, label: "Season record" } : { href: "/admin/seasons/new", label: "Create season record" },
    schedule: season ? { href: `/admin/races?season=${season.id}`, label: "Races" } : null,
    entities: { href: "/admin/people", label: "Register" },
    results: { href: "/admin/import", label: "Import / results" },
    qualifying: season ? { href: `/admin/races?season=${season.id}`, label: "Races" } : null,
    raceDay: season ? { href: `/admin/races?season=${season.id}`, label: "Races" } : null,
    standings: { href: "/admin/statistics", label: "Statistics engine" },
    champion: { href: "#plan", label: "Plan vs standings" },
    editorial: { href: `/admin/content/new?kind=SEASON_SUMMARY&target=season:${year}`, label: "Season summary" },
    continuity: { href: "#continuity", label: "Findings" },
    approval: { href: "#approval", label: "Approval" },
  };

  return (
    <>
      <PageHeader
        title={`${year} Season`}
        kicker="Season workspace · admin only"
        back={{ href: "/admin/canon", label: "Archive completion" }}
        actions={
          <>
            <StagePill stage={p.stage} />
            {year > ARCHIVE_FIRST_YEAR && <Link className="btn btn-secondary btn-sm" href={`/admin/canon/${year - 1}`}>← {year - 1}</Link>}
            {year < u.lastCompletedYear && <Link className="btn btn-secondary btn-sm" href={`/admin/canon/${year + 1}`}>{year + 1} →</Link>}
          </>
        }
      />
      <SavedNotice saved={saved} />
      <div className="mb-4 max-w-4xl space-y-2">
        {!season && (
          <Notice>
            There is no {year} season record yet, so nothing about {year} is public. Planning here is private. Create the season record only when data entry
            starts: once it exists, its public page lists whatever has been published.
          </Notice>
        )}
        {season?.isLocked && <Notice tone="warn">The season record is locked{season.lockReason ? `: ${season.lockReason}` : ""}. Races and results cannot change until it is unlocked with a reason.</Notice>}
      </div>

      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <Card title="Population Checklist">
          <StepLegend />
          <table className="agate mt-2" aria-label="Population checklist">
            <thead><tr><th className="r">#</th><th>Step</th><th className="c">State</th><th>From the records</th><th>Tool</th></tr></thead>
            <tbody>
              {p.steps.map((s) => (
                <tr key={s.key}>
                  <td className="r">{s.n}</td>
                  <td className="whitespace-nowrap">{s.label}{!s.required && <span className="text-ink-3 text-xs"> (optional)</span>}</td>
                  <td className="c"><StepMark state={s.state} title={s.label} /></td>
                  <td className="text-xs">{s.detail}</td>
                  <td className="text-xs whitespace-nowrap">{TOOL[s.key] && <Link className="link" href={TOOL[s.key]!.href}>{TOOL[s.key]!.label}</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <div className="space-y-6">
          <Card title="Canon vs Calculation">
            <table className="agate text-sm" aria-label="Canon vs Calculation">
              <thead><tr><th></th><th>Approved canon</th><th>Engine standings</th></tr></thead>
              <tbody>
                <tr><td>Champion</td><td>{calc(f.plan?.championId ?? null)}</td><td>{calc(f.calcChampionId)}</td></tr>
                <tr><td>Runner-up</td><td>{calc(f.plan?.runnerUpId ?? null)}</td><td>{calc(f.calcRunnerUpId)}</td></tr>
                <tr><td>Points races</td><td>{plan?.plannedRaceCount ?? "Not established"}</td><td>{f.races.points}</td></tr>
                <tr><td>Points system</td><td>{plan?.pointsSystem?.name ?? "Not established"}</td><td>{systems.find((s) => s.id === f.season?.driverPointsSystemId)?.name ?? "—"}</td></tr>
              </tbody>
            </table>
            <p className="text-xs text-ink-3 mt-2">Standings are always calculated by the statistics engine. The canon is never changed to match them, nor they to match it.</p>
          </Card>

          <Card title="Alternate-History Decisions">
            {decisions.length === 0 ? (
              <p className="text-sm text-ink-3">No decisions affect {year}. <Link className="link" href="/admin/divergence/new">Record one</Link>.</p>
            ) : (
              <ul className="text-sm space-y-1">
                {decisions.map((d) => (
                  <li key={d.id}>
                    <DecisionPill decision={d.decision} /> <Link className="link" href={`/admin/divergence/${d.id}`}>{d.title}</Link>
                    <span className="text-xs text-ink-3"> {d.year === year ? "(this season)" : `(${d.year ?? "general"}; affects ${formatYearList(d.affectedYears)})`}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Research" actions={<Link className="text-xs text-gold-2 hover:underline" href={`/admin/research/new?seasonYear=${year}`}>Add</Link>}>
            {research.length === 0 ? (
              <p className="text-sm text-ink-3">No sources or notes for {year}. Research notes are working material, never canon.</p>
            ) : (
              <ul className="text-sm space-y-1">
                {research.map((r) => (
                  <li key={r.id}>
                    <ConfidencePill confidence={r.confidence} /> {r.kind === "NOTE" && <Pill>note</Pill>}{" "}
                    <Link className="link" href={`/admin/research/${r.id}`}>{r.title}</Link>
                    {r.publisher && <span className="text-xs text-ink-3"> — {r.publisher}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <section id="plan" className="mt-8 scroll-mt-4">
        <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">
          Season Plan {plan && <Pill tone={approved ? "ok" : "warn"}>{approved ? "approved canon" : "draft"}</Pill>}
        </h2>
        {approved && (
          <div className="mb-4 max-w-3xl space-y-3">
            <Notice tone="ok">
              Approved {plan!.approvedAt!.toISOString().slice(0, 10)}{plan!.approvedBy ? ` by ${plan!.approvedBy.name}` : ""}. The plan is read-only; reopening it is recorded in the change history.
            </Notice>
            {!complete && (
              <details>
                <summary className="text-sm link cursor-pointer">Reopen the canon…</summary>
                <div className="mt-2 max-w-xl"><AdminForm action={reopenPlanAction.bind(null, year)} submitLabel="Reopen canon" compact><TextArea name="reason" label="Reason" required rows={2} /></AdminForm></div>
              </details>
            )}
          </div>
        )}
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Established Facts">
            {approved ? (
              <dl className="text-sm grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                <dt className="text-ink-3">Points races</dt><dd>{plan!.plannedRaceCount ?? "Not established"}</dd>
                <dt className="text-ink-3">Points system</dt><dd>{plan!.pointsSystem?.name ?? "Not established"}</dd>
                <dt className="text-ink-3">Summary</dt><dd className="whitespace-pre-line">{plan!.summary ?? "—"}</dd>
                <dt className="text-ink-3">Notes</dt><dd className="whitespace-pre-line">{plan!.notes ?? "—"}</dd>
              </dl>
            ) : (
              <AdminForm action={savePlanAction.bind(null, year)} submitLabel={plan ? "Save plan" : "Start the plan"} compact>
                <FieldRow>
                  <NumberField name="plannedRaceCount" label="Points races" defaultValue={plan?.plannedRaceCount} hint="Blank = not yet established." />
                  <Select name="pointsSystemId" label="Points system" options={systems.map((s) => ({ value: s.id, label: s.name }))} placeholder="— Not established —" defaultValue={plan?.pointsSystemId} />
                </FieldRow>
                <TextArea name="summary" label="Season in brief (canon)" defaultValue={plan?.summary} rows={3} />
                <TextArea name="notes" label="Working notes (private, not canon)" defaultValue={plan?.notes} rows={3} />
              </AdminForm>
            )}
          </Card>

          {[{ id: null as string | null, name: "Cup" }, ...otherSeries.map((x) => ({ id: x.id as string | null, name: x.shortName ?? x.name }))].map((ch) => {
            const rows = plan?.standings.filter((st) => st.seriesId === ch.id) ?? [];
            return (
              <Card key={ch.id ?? "premier"} title={ch.id ? `Planned ${ch.name} Standings` : "Planned Final Standings"}>
                {ch.id && <p className="mb-2 text-xs text-ink-3">A separate championship: its plan never mixes with the Cup plan, and approval of the year's canon still turns on the Cup champion.</p>}
                {!plan ? (
                  <p className="text-sm text-ink-3">Start the plan first.</p>
                ) : approved ? (
                  <table className="agate">
                    <thead><tr><th className="r">Pos</th><th>Driver</th></tr></thead>
                    <tbody>
                      {rows.length === 0 && <tr><td colSpan={2} className="text-ink-3 italic">None.</td></tr>}
                      {rows.map((st) => <tr key={st.id}><td className="r">{st.position}</td><td><Link className="link" href={`/admin/people/${st.person.id}`}>{displayName(st.person)}</Link></td></tr>)}
                    </tbody>
                  </table>
                ) : (
                  <AdminForm action={savePlanStandingsAction.bind(null, year, ch.id)} submitLabel="Save standings" compact>
                    <p className="text-xs text-ink-3">Position 1 is the champion, 2 the runner-up. Leave positions that are not yet decided blank — they stay unknown.</p>
                    <div className="grid gap-2 md:grid-cols-2">
                      {Array.from({ length: PLAN_POSITIONS }, (_, i) => (
                        <Select key={i} name={`pos${i + 1}`} label={i === 0 ? "1st — Champion" : i === 1 ? "2nd — Runner-up" : ordinal(i + 1)} options={peopleOpts} placeholder="— Unknown —" defaultValue={rows.find((st) => st.position === i + 1)?.personId} />
                      ))}
                    </div>
                  </AdminForm>
                )}
              </Card>
            );
          })}
        </div>

        <div className="mt-6">
          <Card title="Drivers, Teams, Makes, Tracks, Storylines & Events">
            <table className="agate">
              <thead><tr><th>Series</th><th>Kind</th><th>Item</th><th>Linked</th><th></th></tr></thead>
              <tbody>
                {(!plan || plan.items.length === 0) && <tr><td colSpan={5} className="text-ink-3 italic">Nothing planned yet.</td></tr>}
                {plan?.items.map((it) => (
                  <tr key={it.id}>
                    <td className="text-xs whitespace-nowrap">{it.series ? (it.series.shortName ?? it.series.name) : "Cup"}</td>
                    <td className="text-xs whitespace-nowrap">{it.kind.toLowerCase()}</td>
                    <td>{it.title && <strong>{it.title}</strong>}{it.description && <div className="text-xs text-ink-2 whitespace-pre-line">{it.description}</div>}</td>
                    <td className="text-xs">
                      {[
                        it.person && <Link key="p" className="link" href={`/admin/people/${it.person.id}`}>{displayName(it.person)}</Link>,
                        it.person2 && <Link key="p2" className="link" href={`/admin/people/${it.person2.id}`}>{displayName(it.person2)}</Link>,
                        it.team && <Link key="t" className="link" href={`/admin/teams/${it.team.id}`}>{it.team.name}</Link>,
                        it.manufacturer && <Link key="m" className="link" href={`/admin/manufacturers/${it.manufacturer.id}`}>{it.manufacturer.name}</Link>,
                        it.track && <Link key="k" className="link" href={`/admin/tracks/${it.track.id}`}>{it.track.name}</Link>,
                        it.divergenceNote && <Link key="d" className="link" href={`/admin/divergence/${it.divergenceNote.id}`}>{it.divergenceNote.title}</Link>,
                        it.storyline && <Link key="s" className="link" href={`/admin/storylines/${it.storyline.id}`}>{it.storyline.title}</Link>,
                      ].filter(Boolean).reduce<React.ReactNode[]>((acc, el, i) => (i ? [...acc, " · ", el] : [el]), [])}
                    </td>
                    <td>{!approved && <ActionButton action={deletePlanItemAction.bind(null, year, it.id)} label="Remove" confirm="Remove this plan item?" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {plan && !approved && (
              <details className="mt-3">
                <summary className="text-sm link cursor-pointer">Add an item…</summary>
                <div className="mt-2 max-w-3xl">
                  <AdminForm action={addPlanItemAction.bind(null, year)} submitLabel="Add to plan" compact>
                    <FieldRow cols={3}>
                      <Select name="kind" label="Kind" options={enumOptions(CANON_ENUMS.planItemKind)} defaultValue="DRIVER" />
                      <TextField name="title" label="Title" className="md:col-span-2" />
                    </FieldRow>
                    {otherSeries.length > 0 && <Select name="seriesId" label="Series" options={otherSeries.map((x) => ({ value: x.id, label: x.name }))} placeholder="Cup (premier series)" />}
                    <TextArea name="description" label="Description" rows={2} />
                    <FieldRow cols={3}>
                      <Select name="personId" label="Driver / person" options={peopleOpts} placeholder="—" />
                      <Select name="person2Id" label="Second person (rivalry)" options={peopleOpts} placeholder="—" />
                      <Select name="teamId" label="Team" options={teams.map((t) => ({ value: t.id, label: t.label }))} placeholder="—" />
                    </FieldRow>
                    <FieldRow cols={3}>
                      <Select name="manufacturerId" label="Manufacturer" options={makes.map((m) => ({ value: m.id, label: m.label }))} placeholder="—" />
                      <Select name="trackId" label="Track" options={tracks.map((t) => ({ value: t.id, label: t.name }))} placeholder="—" />
                      <Select name="divergenceNoteId" label="Decision" options={decisions.map((d) => ({ value: d.id, label: d.title }))} placeholder="—" />
                    </FieldRow>
                    <Select name="storylineId" label="Storyline it continues or starts" options={storylineOpts.map((o) => ({ value: o.id, label: `${o.title} (from ${o.startYear})` }))} placeholder="—" />
                  </AdminForm>
                </div>
              </details>
            )}
          </Card>
        </div>

        {plan && !approved && (
          <div className="mt-4 max-w-xl">
            <Card title="Approve as Canon">
              <p className="text-sm mb-2">Approval establishes the plan as canon for {year}. It needs a champion; anything not yet known can stay blank. A planned driver who could not race that season blocks approval unless an exception is documented.</p>
              <ActionButton action={approvePlanAction.bind(null, year)} label="Approve canon" variant="primary">
                <input name="note" className="field-input mb-1" placeholder="Note for the change history (optional)" />
              </ActionButton>
            </Card>
          </div>
        )}
      </section>


      <section id="carry" className="mt-8 scroll-mt-4">
        <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Carried In &amp; Carried Forward</h2>
        <p className="text-sm text-ink-2 mb-3 max-w-3xl">
          Seasons are not rewritten in isolation. These are the approved decisions and open storylines {year} inherits, and what it hands on. Nothing here is
          generated: each item is something to keep consistent, or to decide in a plan.{" "}
          <Link className="link" href={`/admin/storylines/new?year=${year}`}>Start a storyline in {year}</Link>.
        </p>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title={`From Earlier Seasons`}>
            <table className="agate" aria-label="Carried in">
              <thead><tr><th>Thread</th><th>Since</th><th>Latest</th><th>{year} plan</th></tr></thead>
              <tbody>
                {carry.inDecisions.length + carry.inStorylines.length === 0 && <tr><td colSpan={4} className="text-ink-3 italic">Nothing carries into {year} yet.</td></tr>}
                {carry.inDecisions.map((d) => (
                  <tr key={d.id}>
                    <td><Link className="link" href={`/admin/divergence/${d.id}`}>{d.title}</Link> <span className="text-xs text-ink-3">decision</span></td>
                    <td className="num">{d.year}</td>
                    <td className="text-xs">affects {year}</td>
                    <td className="text-xs">—</td>
                  </tr>
                ))}
                {carry.inStorylines.map((st) => (
                  <tr key={st.id}>
                    <td><Link className="link" href={`/admin/storylines/${st.id}`}>{st.title}</Link> <span className="text-xs text-ink-3">{STORYLINE_KIND_LABEL[st.kind]?.toLowerCase()}</span> {st.decision !== "APPROVED" && <DecisionPill decision={st.decision} />}</td>
                    <td className="num">{st.startYear}</td>
                    <td className="text-xs">{st.lastBeat ? `${st.lastBeat.year}: ${st.lastBeat.title}` : "—"}</td>
                    <td className="text-xs">{st.inPlan || st.beatThisYear ? <Pill tone="ok">addressed</Pill> : <Pill tone="warn">not addressed</Pill>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card title="Into Later Seasons">
            <table className="agate" aria-label="Carried forward">
              <thead><tr><th>Thread</th><th>Runs to</th></tr></thead>
              <tbody>
                {carry.outDecisions.length + carry.outStorylines.length === 0 && <tr><td colSpan={2} className="text-ink-3 italic">No decision or storyline continues past {year}.</td></tr>}
                {carry.outDecisions.map((d) => (
                  <tr key={d.id}><td><Link className="link" href={`/admin/divergence/${d.id}`}>{d.title}</Link> <span className="text-xs text-ink-3">decision</span></td><td className="text-xs">{formatYearList(d.laterYears)}</td></tr>
                ))}
                {carry.outStorylines.map((st) => (
                  <tr key={st.id}><td><Link className="link" href={`/admin/storylines/${st.id}`}>{st.title}</Link> <span className="text-xs text-ink-3">{STORYLINE_KIND_LABEL[st.kind]?.toLowerCase()}</span></td><td className="text-xs">{st.endYear ?? "open"}</td></tr>
                ))}
              </tbody>
            </table>
            <h3 className="display text-sm font-bold mt-4 mb-1">Planned records that appear later</h3>
            <p className="text-xs text-ink-3 mb-2">If {year} changes, these later seasons are where the change may need to be reflected.</p>
            <table className="agate" aria-label="Later appearances">
              <thead><tr><th>Record</th><th>Later seasons</th></tr></thead>
              <tbody>
                {carry.laterRecords.length === 0 && <tr><td colSpan={2} className="text-ink-3 italic">The {year} plan names no records yet.</td></tr>}
                {carry.laterRecords.map((r) => (
                  <tr key={`${r.kind}${r.id}`}>
                    <td><Link className="link" href={`/admin/${r.kind === "person" ? "people" : r.kind === "manufacturer" ? "manufacturers" : `${r.kind}s`}/${r.id}`}>{r.label}</Link></td>
                    <td className="text-xs">{r.years.length ? formatYearList(r.years) : "none recorded yet"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      </section>

      <section id="continuity" className="mt-8 scroll-mt-4">
        <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Continuity · {year}</h2>
        <div className="flex flex-wrap items-center gap-3 mb-3 text-sm">
          <span>
            {f.continuity ? <>Last recorded check {f.continuity.ranAt.toISOString().slice(0, 16).replace("T", " ")}: <strong>{f.continuity.errors}</strong> errors, <strong>{f.continuity.warnings}</strong> warnings for {year}.</> : <>No recorded check covers {year}.</>}
          </span>
          <ActionButton action={runContinuityAction} label={`Record a check of ${year}`} variant="secondary" hidden={{ from: String(year), to: String(year), returnTo: `/admin/canon/${year}#continuity` }} />
        </div>
        <p className="text-xs text-ink-3 mb-2">Below: the findings as they stand right now. Nothing is corrected automatically — fix the record through its own page, or document an exception.</p>
        <FindingsTable findings={[...yearFindings, ...generalFindings]} returnTo={`/admin/canon/${year}#continuity`} decisions={decisions.map((d) => ({ id: d.id, title: d.title }))} />
        {exceptions.length > 0 && (
          <div className="mt-4">
            <h3 className="display font-semibold mb-1">Approved exceptions</h3>
            <table className="agate">
              <thead><tr><th>Rule</th><th>Finding</th><th>Reason</th><th>Approved</th></tr></thead>
              <tbody>
                {exceptions.map((e) => (
                  <tr key={e.id}>
                    <td className="text-xs">{RULES[e.ruleCode as keyof typeof RULES]?.label ?? e.ruleCode}</td>
                    <td className="text-xs">{e.summary}</td>
                    <td className="text-xs">{e.reason}</td>
                    <td className="text-xs whitespace-nowrap">{e.approvedAt.toISOString().slice(0, 10)}{e.approvedBy ? ` · ${e.approvedBy.name}` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section id="approval" className="mt-8 scroll-mt-4 max-w-2xl">
        <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Season Approval</h2>
        {complete ? (
          <>
            <Notice tone="ok">
              Approved as complete {plan!.completedAt!.toISOString().slice(0, 10)}{plan!.completedBy ? ` by ${plan!.completedBy.name}` : ""}.{plan!.completionNote ? ` ${plan!.completionNote}` : ""}
            </Notice>
            <details className="mt-3">
              <summary className="text-sm link cursor-pointer">Reopen the season…</summary>
              <div className="mt-2"><AdminForm action={reopenSeasonAction.bind(null, year)} submitLabel="Reopen season" compact><TextArea name="reason" label="Reason" required rows={2} /></AdminForm></div>
            </details>
          </>
        ) : p.readyForApproval ? (
          <AdminForm action={completeSeasonAction.bind(null, year)} submitLabel={`Approve ${year} as complete`} compact>
            <Notice tone="ok">Every required step is done.</Notice>
            <TextArea name="completionNote" label="Note" rows={2} />
            <Checkbox name="lock" label="Lock the season record" hint="Protects its races and results; unlocking later needs a reason." defaultChecked />
            <Hidden name="year" value={String(year)} />
          </AdminForm>
        ) : (
          <Notice>Not ready: {p.blockers.join(", ")}.</Notice>
        )}
      </section>
    </>
  );
}
