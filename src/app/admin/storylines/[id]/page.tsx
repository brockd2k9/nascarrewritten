import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { DecisionPill, STORYLINE_KIND_LABEL } from "@/components/admin/canon";
import { FieldRow, NumberField, Select, TextArea, TextField } from "@/components/admin/fields";
import { Card, Notice, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { getUniverse } from "@/lib/universe";
import {
  addStorylineBeatAction,
  addStorylineLinkAction,
  decideStorylineAction,
  deleteStorylineAction,
  deleteStorylineBeatAction,
  linkStorylineDecisionAction,
  removeStorylineLinkAction,
  updateStorylineAction,
  writeStorylineArticleAction,
} from "../actions";
import { StorylineForm } from "../StorylineForm";
import { raceLabel, SEASON_REF, seasonLabel } from "@/lib/series";

export default async function StorylinePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const st = await db.storyline.findUnique({
    where: { id },
    include: {
      decidedBy: { select: { name: true } },
      links: {
        include: {
          person: { select: { id: true, firstName: true, lastName: true, suffix: true } },
          team: { select: { id: true, name: true } },
          manufacturer: { select: { id: true, name: true } },
          track: { select: { id: true, name: true } },
          race: { select: { id: true, name: true, season: SEASON_REF } },
          season: SEASON_REF,
          document: { select: { id: true, title: true } },
          divergenceNote: { select: { id: true, title: true, decision: true } },
        },
      },
      beats: {
        orderBy: [{ year: "asc" }, { sortOrder: "asc" }],
        include: {
          race: { select: { id: true, name: true } },
          document: { select: { id: true, title: true } },
          divergenceNote: { select: { id: true, title: true } },
          timelineEvent: { select: { id: true, title: true } },
        },
      },
      planItems: { select: { plan: { select: { year: true, status: true } } } },
      sourceRun: { select: { id: true, title: true } },
    },
  });
  if (!st) notFound();
  const articleRev = await db.contentRevision.findFirst({ where: { aiContext: { path: ["articleKey"], equals: `storyline:${id}` } }, orderBy: { createdAt: "desc" }, select: { document: { select: { id: true, slug: true, publishedRevisionId: true } } } });
  const article = articleRev?.document ?? null;
  const u = await getUniverse();
  // The simulator's side: relationship records of this storyline, and what simulations proposed for it.
  const rels = await db.driverRelationship.findMany({
    where: { storylineId: id },
    select: { id: true, type: true, status: true, decision: true, startYear: true, endYear: true, driverA: { select: { id: true, firstName: true, lastName: true, suffix: true } }, driverB: { select: { id: true, firstName: true, lastName: true, suffix: true } } },
    orderBy: { startYear: "asc" },
  });
  const proposals = await db.consequenceProposal.findMany({
    where: { kind: { in: ["STORYLINE_BEAT", "NEW_RELATIONSHIP"] }, payload: { path: ["storylineId"], equals: id } },
    select: { id: true, title: true, status: true, kind: true, run: { select: { id: true, title: true } } },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  const linkedDrivers = st.links.filter((l) => l.person).map((l) => l.person!);
  const pairs: [typeof linkedDrivers[number], typeof linkedDrivers[number]][] = [];
  for (let i = 0; i < linkedDrivers.length; i++) for (let j = i + 1; j < linkedDrivers.length; j++) pairs.push([linkedDrivers[i]!, linkedDrivers[j]!]);
  const recordFor = (a: string, b: string) => rels.find((r) => (r.driverA.id === a && r.driverB.id === b) || (r.driverA.id === b && r.driverB.id === a));
  const decisions = await db.divergenceNote.findMany({ where: { decision: { not: "REJECTED" } }, select: { id: true, title: true, year: true }, orderBy: [{ year: "asc" }, { title: "asc" }] });
  const through = Math.min(st.endYear ?? u.lastCompletedYear, u.lastCompletedYear);
  const plans = await db.seasonPlan.findMany({ where: { year: { gte: st.startYear, lte: through } }, select: { year: true, status: true } });
  const runs = Array.from({ length: Math.max(0, through - st.startYear + 1) }, (_, i) => st.startYear + i);
  const planned = new Set(st.planItems.map((p) => p.plan.year));

  const linkLabel = (l: (typeof st.links)[number]): [string, string] =>
    l.person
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
                : l.document
                  ? [`/admin/content/${l.document.id}`, l.document.title]
                  : l.divergenceNote
                    ? [`/admin/divergence/${l.divergenceNote.id}`, `Decision: ${l.divergenceNote.title}`]
                    : ["#", "—"];

  return (
    <>
      <PageHeader
        title={st.title}
        kicker={`${STORYLINE_KIND_LABEL[st.kind]} · ${st.startYear}–${st.endYear ?? "open"} · admin only`}
        back={{ href: "/admin/storylines", label: "Storylines" }}
        actions={<ActionButton action={deleteStorylineAction.bind(null, id)} label="Delete" confirm="Delete this storyline, its links and beats?" />}
      />
      <SavedNotice saved={saved} />
      {st.sourceRun && (
        <div className="mb-4 max-w-3xl">
          <Notice>
            Formed automatically from the approved simulation <Link className="link" href={`/admin/simulation/runs/${st.sourceRun.id}`}>{st.sourceRun.title}</Link>.
            {st.decision === "PROPOSED" ? " Approve it to make it canon (and have later simulations follow it), edit it, or reject it: a rejected storyline is not formed again." : ""}
          </Notice>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <div className="max-w-3xl space-y-6">
          <StorylineForm action={updateStorylineAction.bind(null, id)} storyline={st} />

          <section id="beats" className="scroll-mt-4">
            <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Beats</h2>
            <p className="text-sm text-ink-2 mb-2">Each development, in the season it happened, with the race, text, timeline event or decision that documents it.</p>
            <table className="agate" aria-label="Storyline beats">
              <thead><tr><th>Year</th><th>Development</th><th>Documented by</th><th></th></tr></thead>
              <tbody>
                {st.beats.length === 0 && <tr><td colSpan={4} className="text-ink-3 italic">No beats yet.</td></tr>}
                {st.beats.map((b) => (
                  <tr key={b.id}>
                    <td className="num"><Link className="link" href={`/admin/canon/${b.year}`}>{b.year}</Link></td>
                    <td><strong>{b.title}</strong>{b.description && <div className="text-xs text-ink-2 whitespace-pre-line">{b.description}</div>}</td>
                    <td className="text-xs">
                      {[
                        b.race && <Link key="r" className="link" href={`/admin/races/${b.race.id}`}>{b.race.name}</Link>,
                        b.document && <Link key="d" className="link" href={`/admin/content/${b.document.id}`}>{b.document.title}</Link>,
                        b.timelineEvent && <Link key="t" className="link" href={`/admin/timeline/${b.timelineEvent.id}`}>{b.timelineEvent.title}</Link>,
                        b.divergenceNote && <Link key="n" className="link" href={`/admin/divergence/${b.divergenceNote.id}`}>{b.divergenceNote.title}</Link>,
                      ].filter(Boolean).reduce<React.ReactNode[]>((acc, el, i) => (i ? [...acc, " · ", el] : [el]), [])}
                    </td>
                    <td><ActionButton action={deleteStorylineBeatAction.bind(null, id, b.id)} label="Remove" confirm="Remove this beat?" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <details className="mt-3">
              <summary className="text-sm link cursor-pointer">Add a beat…</summary>
              <div className="mt-2">
                <AdminForm action={addStorylineBeatAction.bind(null, id)} submitLabel="Add beat" compact>
                  <FieldRow cols={3}>
                    <NumberField name="year" label="Season" required />
                    <TextField name="title" label="What happened" required className="md:col-span-2" />
                  </FieldRow>
                  <TextArea name="description" label="Detail" rows={2} />
                  <FieldRow>
                    <TextField name="ref" label="Documented by (race or text)" placeholder="race:1949/slug or document:slug" />
                    <Select name="divergenceNoteId" label="Decision" options={decisions.map((d) => ({ value: d.id, label: `${d.year ?? "—"} ${d.title}` }))} placeholder="—" />
                  </FieldRow>
                </AdminForm>
              </div>
            </details>
          </section>
        </div>

        <div className="space-y-6">
          <Card title="Decision">
            <p className="text-sm mb-2">
              <DecisionPill decision={st.decision} />
              {st.decidedAt && <span className="text-xs text-ink-3"> {st.decidedAt.toISOString().slice(0, 10)}{st.decidedBy ? ` · ${st.decidedBy.name}` : ""}</span>}
            </p>
            {st.decisionNote && <p className="text-sm whitespace-pre-line mb-2">{st.decisionNote}</p>}
            {st.decision === "PROPOSED" && <Notice tone="warn">A proposal is not canon. Seasons that use it show it as an open question until it is approved or rejected.</Notice>}
            <div className="mt-3">
              <AdminForm action={decideStorylineAction.bind(null, id)} submitLabel="Record decision" compact>
                <Select
                  name="decision"
                  label="Decision"
                  options={[
                    { value: "APPROVED", label: "Approve as canon" },
                    { value: "REJECTED", label: "Reject" },
                    { value: "PROPOSED", label: "Return to proposed" },
                  ].filter((o) => o.value !== st.decision)}
                />
                <TextArea name="decisionNote" label="Note (required to reject or reopen)" rows={2} />
              </AdminForm>
            </div>
          </Card>

          <Card title="News Article">
            {article ? (
              <p className="text-sm">
                <Link className="link" href={`/admin/content/${article.id}`}>The storyline&apos;s article</Link>{" "}
                <Pill tone={article.publishedRevisionId ? "ok" : "warn"}>{article.publishedRevisionId ? "published" : "not published"}</Pill>
                {article.publishedRevisionId && article.slug && <> · <Link className="link" href={`/news/${article.slug}`}>public page</Link></>}
              </p>
            ) : (
              <p className="text-sm text-ink-2">{st.decision === "APPROVED" ? "Not written yet." : "Written once the storyline is approved."}</p>
            )}
            {st.decision === "APPROVED" && (
              <div className="mt-2"><ActionButton action={writeStorylineArticleAction.bind(null, id)} label={article ? "Write the article again" : "Write the article"} variant="secondary" /></div>
            )}
            <p className="text-xs text-ink-3 mt-1">
              An approved storyline appears in the public news as a feature: its summary and its beats, in order. It is rewritten after every change here (a beat, a link, an edit),
              published when it passes the fact check (else kept as a draft), and taken off the site if the storyline is rejected, reopened or deleted. The notes are never used.
            </p>
          </Card>

          <Card title="Involves">
            <div id="links" className="scroll-mt-4" />
            {st.links.length === 0 ? (
              <p className="text-sm text-ink-3">Nothing linked. Link the drivers, owners, crew chiefs, teams, makes, tracks, races, texts and decisions it involves.</p>
            ) : (
              <ul className="text-sm space-y-1">
                {st.links.map((l) => {
                  const [href, label] = linkLabel(l);
                  return (
                    <li key={l.id} className="flex items-center gap-2">
                      <Link className="link" href={href}>{label}</Link>
                      {l.role && <span className="text-xs text-ink-3">{l.role}</span>}
                      <ActionButton action={removeStorylineLinkAction.bind(null, id, l.id)} label="Unlink" />
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mt-3 space-y-3">
              <AdminForm action={addStorylineLinkAction.bind(null, id)} submitLabel="Link" compact>
                <FieldRow>
                  <TextField name="ref" label="Record" required placeholder="driver:slug, team:slug, track:slug, manufacturer:slug, season:1949, race:1949/slug, document:slug" />
                  <TextField name="role" label="Part (optional)" placeholder="rival, owner, crew chief…" />
                </FieldRow>
              </AdminForm>
              <AdminForm action={linkStorylineDecisionAction.bind(null, id)} submitLabel="Link decision" compact>
                <Select name="divergenceNoteId" label="Alternate-history decision" options={decisions.map((d) => ({ value: d.id, label: `${d.year ?? "—"} ${d.title}` }))} placeholder="—" />
              </AdminForm>
            </div>
          </Card>

          <Card title="In the Simulator">
            <div id="simulator" className="scroll-mt-4" />
            {st.decision !== "APPROVED" ? (
              <Notice tone="warn">The simulator reads only approved storylines. Approve it to have its drivers&apos; races proposed as beats{st.kind === "RIVALRY" ? " and its drivers raced as rivals" : ""}.</Notice>
            ) : (
              <p className="text-sm text-ink-2 mb-2">
                {st.kind === "RIVALRY"
                  ? "When its drivers race each other in a simulation, they race as rivals: by the relationship record below where there is one, otherwise as a rivalry with unknown intensity, tension and respect. "
                  : ""}
                After each simulation its drivers took part in, the run proposes a beat with their results (approve it under Consequences).
              </p>
            )}
            {linkedDrivers.length === 0 && <p className="text-sm text-ink-3">Link its drivers above for the simulator to follow it.</p>}
            {st.kind === "RIVALRY" && pairs.length > 0 && (
              <table className="agate mt-2" aria-label="Rival drivers in the simulator">
                <thead><tr><th>Drivers</th><th>In the simulator</th></tr></thead>
                <tbody>
                  {pairs.map(([a, b]) => {
                    const r = recordFor(a.id, b.id);
                    return (
                      <tr key={`${a.id}-${b.id}`}>
                        <td>{displayName(a)} – {displayName(b)}</td>
                        <td className="text-xs">
                          {r ? (
                            <Link className="link" href={`/admin/simulation/relationships/${r.id}`}>{r.type.toLowerCase().replace(/_/g, " ")}, {r.decision.toLowerCase()}{r.decision === "APPROVED" ? `, ${r.status.toLowerCase()}` : ""}</Link>
                          ) : (
                            <>
                              rivalry, values unknown ·{" "}
                              <Link className="link" href={`/admin/simulation/relationships/new?driverAId=${a.id}&driverBId=${b.id}&storylineId=${id}&type=RIVALRY&startYear=${st.startYear}`}>add a relationship record</Link>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {rels.filter((r) => !pairs.some(([a, b]) => recordFor(a.id, b.id)?.id === r.id)).map((r) => (
              <p key={r.id} className="text-xs mt-1">
                <Link className="link" href={`/admin/simulation/relationships/${r.id}`}>{displayName(r.driverA)} – {displayName(r.driverB)}</Link> ({r.type.toLowerCase().replace(/_/g, " ")}, {r.decision.toLowerCase()})
              </p>
            ))}
            <h3 className="text-sm font-semibold mt-3 mb-1">From simulations</h3>
            {proposals.length === 0 ? (
              <p className="text-sm text-ink-3">No simulation has proposed anything for it yet.</p>
            ) : (
              <ul className="text-sm space-y-1">
                {proposals.map((p) => (
                  <li key={p.id}>
                    <Link className="link" href={`/admin/simulation/consequences/${p.id}`}>{p.title}</Link>{" "}
                    <Pill tone={p.status === "APPROVED" ? "ok" : p.status === "REJECTED" ? "muted" : "warn"}>{p.status.toLowerCase().replace("_", " ")}</Pill>
                    {p.run && <span className="text-xs text-ink-3"> · <Link className="link" href={`/admin/simulation/runs/${p.run.id}`}>{p.run.title}</Link></span>}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Seasons It Runs Through">
            <table className="agate">
              <thead><tr><th>Year</th><th>Beat</th><th>Season plan</th></tr></thead>
              <tbody>
                {runs.length === 0 && <tr><td colSpan={3} className="text-ink-3 italic">Starts after the archive&apos;s last completed season.</td></tr>}
                {runs.map((y) => {
                  const p = plans.find((x) => x.year === y);
                  return (
                    <tr key={y}>
                      <td className="num"><Link className="link" href={`/admin/canon/${y}`}>{y}</Link></td>
                      <td className="text-xs">{st.beats.some((b) => b.year === y) ? "■" : "—"}</td>
                      <td className="text-xs">{!p ? "no plan" : planned.has(y) ? <Pill tone="ok">addressed</Pill> : <span>{p.status.toLowerCase()}, not addressed</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="text-xs text-ink-3 mt-2">A season&apos;s plan addresses a storyline by adding it as a plan item. What happens next is decided there, never generated.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
