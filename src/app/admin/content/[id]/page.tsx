import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { Checkbox, FieldRow, Select, TextArea, TextField } from "@/components/admin/fields";
import { Card, Notice, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { providerStatus } from "@/editorial/ai/provider";
import { mediaUrl } from "@/editorial/media-format";
import { REF_INCLUDE, refOf, refSuggestions } from "@/editorial/refs";
import { sectionDefs, sectionsOf } from "@/editorial/sections";
import { TOKEN_HELP } from "@/editorial/tokens";
import { db } from "@/lib/db";
import { toDateInput } from "@/lib/dates";
import { displayName, humanize } from "@/lib/format";
import {
  addRelationAction,
  deleteDocumentAction,
  discardDraftAction,
  generateDraftAction,
  markReviewedAction,
  moveMediaLinkAction,
  placeMediaAction,
  previewDraftAction,
  publishAction,
  removeRelationAction,
  restoreRevisionAction,
  saveDraftAction,
  unlinkMediaAction,
  unpublishAction,
  updateMetaAction,
} from "../actions";
import { IssueList, SectionEditor } from "../SectionEditor";
import { raceLabel, racePath, SEASON_REF, seasonLabel, seasonPath, SERIES_REF } from "@/lib/series";

function stamp(d: Date | null | undefined) {
  return d ? d.toISOString().slice(0, 16).replace("T", " ") : "—";
}

const CATEGORY_OPTIONS = ["RACE_REPORT", "DRIVER_NEWS", "TEAM_NEWS", "CHAMPIONSHIP_UPDATE", "MANUFACTURER_NEWS", "TRACK_NEWS", "RULE_CHANGE", "HISTORICAL_DEVELOPMENT", "INTERVIEW", "FEATURE"].map((c) => ({ value: c, label: humanize(c) }));

type Checks = { at: string; errors: number; warnings: number; issues: { level: string; code: string; message: string; excerpt?: string; section?: string }[] };
type AiContext = { mode?: string; provider?: string; model?: string | null; asOf?: string; factSheet?: string; gaps?: string[]; limitations?: string[]; brief?: string | null; generatedAt?: string };

export default async function EditDocumentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; published?: string; drafted?: string }>;
}) {
  const { id } = await params;
  const { saved, published, drafted } = await searchParams;
  const doc = await db.contentDocument.findUnique({
    where: { id },
    include: {
      revisions: {
        orderBy: { createdAt: "desc" },
        include: { author: { select: { name: true } }, approvedBy: { select: { name: true } } },
      },
      race: { select: { id: true, name: true, slug: true, season: SEASON_REF } },
      season: { select: { id: true, year: true, series: SERIES_REF } },
      person: { select: { id: true, slug: true, firstName: true, lastName: true, suffix: true } },
      team: { select: { id: true, name: true, slug: true } },
      track: { select: { id: true, name: true, slug: true } },
      manufacturer: { select: { id: true, name: true, slug: true } },
      relations: { include: REF_INCLUDE },
      mediaLinks: { orderBy: [{ role: "asc" }, { sortOrder: "asc" }], include: { media: true } },
      reviewFlags: { orderBy: { createdAt: "desc" }, take: 10, include: { resolvedBy: { select: { name: true } } } },
    },
  });
  if (!doc) notFound();

  const draft = doc.revisions.find((r) => r.status === "DRAFT" || r.status === "PENDING_REVIEW") ?? null;
  const live = doc.revisions.find((r) => r.id === doc.publishedRevisionId) ?? null;
  const defs = sectionDefs(doc.kind);
  const working = draft ?? live;
  const initial = working ? sectionsOf(doc.kind, working) : {};
  const checks = (draft?.checks ?? null) as Checks | null;
  const ai = (draft?.aiContext ?? null) as AiContext | null;
  const openFlags = doc.reviewFlags.filter((f) => !f.resolvedAt);
  const ai_status = providerStatus();
  const suggestions = await refSuggestions();
  const isArticle = doc.kind === "ARTICLE";

  const attached = doc.race
    ? { label: raceLabel(doc.race), admin: `/admin/races/${doc.race.id}`, pub: racePath(doc.race) }
    : doc.season
      ? { label: seasonLabel(doc.season), admin: `/admin/seasons/${doc.season.id}`, pub: seasonPath(doc.season) }
      : doc.person
        ? { label: displayName(doc.person), admin: `/admin/people/${doc.person.id}`, pub: `/drivers/${doc.person.slug}` }
        : doc.team
          ? { label: doc.team.name, admin: `/admin/teams/${doc.team.id}`, pub: `/teams/${doc.team.slug}` }
          : doc.track
            ? { label: doc.track.name, admin: `/admin/tracks/${doc.track.id}`, pub: `/tracks/${doc.track.slug}` }
            : doc.manufacturer
              ? { label: doc.manufacturer.name, admin: `/admin/manufacturers/${doc.manufacturer.id}`, pub: `/manufacturers/${doc.manufacturer.slug}` }
              : isArticle && doc.slug
                ? { label: "News archive", admin: "/admin/content", pub: `/news/${doc.slug}` }
                : null;

  return (
    <>
      <PageHeader
        title={doc.title}
        kicker={humanize(doc.kind)}
        back={{ href: "/admin/content", label: "Content" }}
        actions={
          <>
            {attached && <Link className="btn btn-secondary" href={attached.pub} target="_blank">Public page ↗</Link>}
            {!doc.publishedRevisionId && <ActionButton action={deleteDocumentAction.bind(null, id)} label="Delete" confirm="Delete this document and all its revisions?" />}
          </>
        }
      />
      <SavedNotice saved={saved} />
      {published && <div className="mb-4"><Notice tone="ok">Published. The public page now shows this revision.</Notice></div>}
      {drafted && <div className="mb-4"><Notice tone="warn">A generated draft was saved. It is not published: read every section against the record, edit it, and publish only when it is right.</Notice></div>}

      {openFlags.length > 0 && (
        <div className="mb-6 border-4 border-red bg-red/5 p-4">
          <h2 className="display font-extrabold text-lg text-red">Needs review: the record changed</h2>
          <p className="text-sm mb-2">The published text was written against facts that have since changed. Read it again; correct and republish, or confirm it is still right.</p>
          {openFlags.map((f) => (
            <div key={f.id} className="text-sm border-t border-rule py-2">
              <div className="text-xs text-ink-3">{stamp(f.createdAt)}{f.changeSetId && <> · <Link className="link" href={`/admin/history/${f.changeSetId}`}>change set</Link></>}</div>
              <ul className="list-disc ml-5">
                {((f.details as { label: string; before: unknown; after: unknown }[] | null) ?? []).map((d, n) => (
                  <li key={n}>
                    {d.label}: <s className="text-ink-3">{String(d.before ?? "unknown")}</s> → <strong>{String(d.after ?? "unknown")}</strong>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <AdminForm action={markReviewedAction.bind(null, id)} submitLabel="Mark reviewed — text is still correct" compact>
            <TextField name="note" label="Review note" placeholder="Optional" />
          </AdminForm>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-6 min-w-0">
          <Card title={draft ? "Working Draft" : "Start a New Draft"}>
            {draft?.origin === "AI_ASSISTED" && (
              <div className="mb-3"><Notice tone="warn">This draft was generated{ai?.mode === "ai" ? " by an AI model" : " from the archive template"}. Check every sentence against the record before publishing.</Notice></div>
            )}
            {!draft && live && <p className="text-xs text-ink-3 mb-2">Editing starts from the published text. Saving creates a new draft; the public page is unchanged until you publish.</p>}
            <SectionEditor
              action={saveDraftAction.bind(null, id)}
              preview={previewDraftAction.bind(null, id)}
              defs={defs}
              initial={initial}
              initialSummary={draft?.summary ?? ""}
              tokenHelp={TOKEN_HELP}
            />
          </Card>

          {checks && (
            <Card title="Fact Check of the Saved Draft">
              <p className="text-xs text-ink-3 mb-2">Checked {stamp(new Date(checks.at))}. Errors block publishing; there is no override — correct the text or the record.</p>
              <IssueList issues={checks.issues} errors={checks.errors} warnings={checks.warnings} defs={defs} />
            </Card>
          )}

          {ai && (
            <Card title="How This Draft Was Generated">
              <dl className="text-sm grid grid-cols-[9rem_1fr] gap-y-1">
                <dt className="text-ink-3">Method</dt>
                <dd>{ai.mode === "ai" ? `AI model (${ai.provider}${ai.model ? `, ${ai.model}` : ""})` : "Archive template (no model)"}</dd>
                <dt className="text-ink-3">Facts as of</dt>
                <dd>{ai.asOf}</dd>
                {ai.brief && (<><dt className="text-ink-3">Brief</dt><dd>{ai.brief}</dd></>)}
              </dl>
              {!!ai.limitations?.length && (
                <div className="mt-3">
                  <div className="display text-xs font-semibold tracking-wider">What the archive could not supply</div>
                  <ul className="list-disc ml-5 text-sm">{ai.limitations.map((l, n) => <li key={n}>{l}</li>)}</ul>
                </div>
              )}
              {ai.factSheet && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm link">The fact sheet the draft was written from</summary>
                  <pre className="mt-2 text-xs whitespace-pre-wrap bg-paper-2 p-3 max-h-96 overflow-auto">{ai.factSheet}</pre>
                </details>
              )}
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card title="Publication">
            <div className="text-sm space-y-2">
              <div>
                Public: {live ? <Pill tone="ok">published {stamp(live.approvedAt)}</Pill> : <Pill>not published</Pill>}
                {doc.needsReview && <> <Pill tone="bad">needs review</Pill></>}
              </div>
              {live && <div className="text-xs text-ink-3">Approved by {live.approvedBy?.name ?? "—"}{doc.factCheckedAt && ` · facts checked ${stamp(doc.factCheckedAt)}`}</div>}
              {isArticle && doc.inUniverseDate && <div className="text-xs text-ink-3">Visible to readers from its dateline, {toDateInput(doc.inUniverseDate)}, if that is on or before the universe date.</div>}
              {draft ? (
                <div className="space-y-2 pt-2 border-t border-rule">
                  <div>Draft saved {stamp(draft.updatedAt)} {draft.origin === "AI_ASSISTED" && <Pill tone="bad">AI-assisted</Pill>}{draft.origin === "IMPORTED" && <Pill tone="warn">Imported</Pill>}</div>
                  {checks && checks.errors > 0 && <Notice tone="warn">The saved draft has {checks.errors} fact-check error{checks.errors === 1 ? "" : "s"}; publishing will be refused until they are fixed.</Notice>}
                  <ActionButton
                    action={publishAction.bind(null, id, draft.id)}
                    label="Publish this draft"
                    variant="primary"
                    confirm={live ? "Replace the published version with this draft?" : "Publish this draft to the public site?"}
                  >
                    {draft.origin === "AI_ASSISTED" && (
                      <label className="flex items-start gap-2 text-xs">
                        <input type="checkbox" name="confirmAiReview" className="mt-0.5 accent-red" />
                        I have reviewed this AI-assisted draft against the database and approve it.
                      </label>
                    )}
                  </ActionButton>
                  <ActionButton action={discardDraftAction.bind(null, id, draft.id)} label="Discard draft" variant="secondary" confirm="Discard this draft? It stays in the history as rejected." />
                </div>
              ) : (
                <p className="text-xs text-ink-3 pt-2 border-t border-rule">No unpublished draft. Save in the editor to start one.</p>
              )}
              {live && (
                <div className="pt-2 border-t border-rule">
                  <ActionButton action={unpublishAction.bind(null, id)} label="Unpublish" confirm="Remove this text from the public site? It stays in the history." />
                </div>
              )}
            </div>
          </Card>

          <Card title="Drafting Assistant">
            <p className="text-xs text-ink-3 mb-2">
              Builds a draft from the archive only — results, statistics and recorded events. Gaps are listed, never filled. The draft is saved unpublished and any open draft is kept in the history.
            </p>
            <AdminForm action={generateDraftAction.bind(null, id)} submitLabel="Generate draft" compact>
              <Select
                name="mode"
                label="Method"
                defaultValue="template"
                options={[
                  { value: "template", label: "Archive template (no AI)" },
                  ...(ai_status.available ? [{ value: "ai", label: `AI model${ai_status.name === "mock" ? " (test mock)" : ""}` }] : []),
                ]}
              />
              <TextArea name="brief" label="Brief for the AI model" rows={2} hint="Optional: angle or emphasis. It cannot add facts." />
            </AdminForm>
            {!ai_status.available && <p className="text-xs text-ink-3 mt-2">AI model unavailable: {ai_status.reason}</p>}
          </Card>

          <Card title="Details">
            {attached && doc.kind !== "ARTICLE" && (
              <p className="text-sm mb-3">About: <Link className="link" href={attached.admin}>{attached.label}</Link></p>
            )}
            <AdminForm action={updateMetaAction.bind(null, id)} submitLabel="Save details" compact>
              <TextField name="title" label="Headline / title" required defaultValue={doc.title} />
              <TextField name="subtitle" label="Subheadline" defaultValue={doc.subtitle} />
              <TextField name="byline" label="Byline" defaultValue={doc.byline} hint="As printed, e.g. “By the Staff”. Leave blank if unknown." />
              {isArticle && (
                <>
                  <FieldRow>
                    <TextField name="slug" label="URL slug" defaultValue={doc.slug} />
                    <TextField name="inUniverseDate" label="Dateline" type="date" defaultValue={toDateInput(doc.inUniverseDate)} />
                  </FieldRow>
                  <Select name="category" label="Category" defaultValue={doc.category} placeholder="—" options={CATEGORY_OPTIONS} />
                </>
              )}
              {!isArticle && <input type="hidden" name="inUniverseDate" value={toDateInput(doc.inUniverseDate)} />}
              <TextField name="tags" label="Tags" defaultValue={doc.tags.join(", ")} hint="Comma-separated, e.g. rivalry, superspeedway" />
              <Checkbox name="featured" label="Feature on the front page" defaultChecked={doc.featured} />
            </AdminForm>
          </Card>

          <Card title="Related Records">
            <p className="text-xs text-ink-3 mb-2">Link the drivers, races, teams, tracks, manufacturers and seasons this text concerns. Articles appear on their pages and in the news filters.</p>
            <ul className="text-sm mb-3 space-y-1">
              {doc.relations.length === 0 && <li className="text-ink-3 italic">None.</li>}
              {doc.relations.map((r) => {
                const ref = refOf(r);
                return (
                  <li key={r.id} className="flex items-center justify-between gap-2">
                    <span>{ref?.label ?? "?"} <span className="text-xs text-ink-3 font-mono">{ref?.ref}</span></span>
                    <ActionButton action={removeRelationAction.bind(null, id, r.id)} label="Remove" variant="secondary" />
                  </li>
                );
              })}
            </ul>
            <AdminForm action={addRelationAction.bind(null, id)} submitLabel="Add" compact>
              <TextField name="ref" label="Record" placeholder="driver:slug · race:1987/slug · season:1987" />
            </AdminForm>
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer link">Reference list</summary>
              <ul className="mt-1 max-h-48 overflow-auto font-mono">
                {suggestions.map((s) => <li key={s.value}>{s.value} <span className="font-sans text-ink-3">{s.label}</span></li>)}
              </ul>
            </details>
          </Card>

          <Card title="Photographs">
            <p className="text-xs text-ink-3 mb-2">From the <Link className="link" href="/admin/media">media library</Link>. Inline photos go in the text as {"{{photo media:slug}}"}.</p>
            <ul className="space-y-2 mb-3">
              {doc.mediaLinks.length === 0 && <li className="text-sm text-ink-3 italic">None placed.</li>}
              {doc.mediaLinks.map((l) => (
                <li key={l.id} className="flex gap-2 text-xs border-b border-rule pb-2">
                  <img src={mediaUrl(l.media)} alt="" className="w-16 h-12 object-cover border border-rule" />
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold truncate">{l.media.title}</div>
                    <div className="text-ink-3">{l.role === "PRIMARY" ? "Lead photo" : "Gallery"}</div>
                    <div className="flex gap-1 mt-1">
                      <ActionButton action={moveMediaLinkAction.bind(null, id, l.id, -1)} label="↑" variant="secondary" />
                      <ActionButton action={moveMediaLinkAction.bind(null, id, l.id, 1)} label="↓" variant="secondary" />
                      <ActionButton action={unlinkMediaAction.bind(null, id, l.id)} label="Remove" variant="secondary" />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <AdminForm action={placeMediaAction.bind(null, id)} submitLabel="Place photo" compact>
              <TextField name="media" label="Image slug" placeholder="media slug" />
              <Select name="role" label="Use as" defaultValue="GALLERY" options={[{ value: "GALLERY", label: "Gallery" }, { value: "PRIMARY", label: "Lead photo" }]} />
              <TextField name="caption" label="Caption here" hint="Optional; overrides the library caption on this page." />
            </AdminForm>
          </Card>

          <Card title="Revision History">
            <ol className="text-sm space-y-2">
              {doc.revisions.length === 0 && <li className="text-ink-3 italic">No revisions yet.</li>}
              {doc.revisions.map((r) => (
                <li key={r.id} className="border-b border-rule pb-2">
                  <div className="flex flex-wrap items-center gap-1">
                    <Pill tone={r.status === "PUBLISHED" ? "ok" : r.status === "REJECTED" ? "bad" : r.status === "SUPERSEDED" ? "muted" : "warn"}>
                      {humanize(r.status)}
                    </Pill>
                    {r.origin === "AI_ASSISTED" && <Pill tone="bad">AI</Pill>}{r.origin === "IMPORTED" && <Pill tone="warn">Imported</Pill>}
                    <span className="text-xs text-ink-3">{stamp(r.createdAt)}</span>
                  </div>
                  <div className="text-xs text-ink-3">
                    by {r.author?.name ?? "—"}
                    {r.approvedBy && ` · approved by ${r.approvedBy.name}`} · {r.body.trim() ? r.body.trim().split(/\s+/).length : 0} words
                  </div>
                  {r.summary && <div className="text-xs italic">{r.summary}</div>}
                  {r.status !== "DRAFT" && r.status !== "PENDING_REVIEW" && (
                    <div className="mt-1">
                      <ActionButton
                        action={restoreRevisionAction.bind(null, id, r.id)}
                        label="Restore as draft"
                        variant="secondary"
                        confirm={draft ? "This replaces the text of the current working draft. Continue?" : undefined}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ol>
            {doc.reviewFlags.some((f) => f.resolvedAt) && (
              <details className="mt-3 text-xs">
                <summary className="cursor-pointer link">Resolved review flags</summary>
                <ul className="mt-1 space-y-1">
                  {doc.reviewFlags.filter((f) => f.resolvedAt).map((f) => (
                    <li key={f.id}>{stamp(f.resolvedAt)} — {f.resolution} ({f.resolvedBy?.name ?? "—"})<div className="text-ink-3">{f.reason}</div></li>
                  ))}
                </ul>
              </details>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
