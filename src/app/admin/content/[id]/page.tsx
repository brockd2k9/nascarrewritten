import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, TextField } from "@/components/admin/fields";
import { Card, Notice, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { toDateInput } from "@/lib/dates";
import { displayName, humanize } from "@/lib/format";
import {
  deleteDocumentAction,
  discardDraftAction,
  publishAction,
  restoreRevisionAction,
  saveDraftAction,
  unpublishAction,
  updateMetaAction,
} from "../actions";
import { DraftEditor } from "../DraftEditor";

function stamp(d: Date | null | undefined) {
  return d ? d.toISOString().slice(0, 16).replace("T", " ") : "—";
}

export default async function EditDocumentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; published?: string }>;
}) {
  const { id } = await params;
  const { saved, published } = await searchParams;
  const doc = await db.contentDocument.findUnique({
    where: { id },
    include: {
      revisions: {
        orderBy: { createdAt: "desc" },
        include: { author: { select: { name: true } }, approvedBy: { select: { name: true } } },
      },
      race: { select: { id: true, name: true, slug: true, season: { select: { year: true } } } },
      season: { select: { id: true, year: true } },
      person: { select: { id: true, slug: true, firstName: true, lastName: true, suffix: true } },
      team: { select: { id: true, name: true, slug: true } },
      track: { select: { id: true, name: true, slug: true } },
      manufacturer: { select: { id: true, name: true, slug: true } },
    },
  });
  if (!doc) notFound();

  const draft = doc.revisions.find((r) => r.status === "DRAFT" || r.status === "PENDING_REVIEW") ?? null;
  const live = doc.revisions.find((r) => r.id === doc.publishedRevisionId) ?? null;
  const attached = doc.race
    ? { label: `${doc.race.season.year} ${doc.race.name}`, admin: `/admin/races/${doc.race.id}`, pub: `/seasons/${doc.race.season.year}/races/${doc.race.slug}` }
    : doc.season
      ? { label: `${doc.season.year} season`, admin: `/admin/seasons/${doc.season.id}`, pub: `/seasons/${doc.season.year}` }
      : doc.person
        ? { label: displayName(doc.person), admin: `/admin/people/${doc.person.id}`, pub: `/drivers/${doc.person.slug}` }
        : doc.team
          ? { label: doc.team.name, admin: `/admin/teams/${doc.team.id}`, pub: `/teams/${doc.team.slug}` }
          : doc.track
            ? { label: doc.track.name, admin: `/admin/tracks/${doc.track.id}`, pub: `/tracks/${doc.track.slug}` }
            : doc.manufacturer
              ? { label: doc.manufacturer.name, admin: `/admin/manufacturers/${doc.manufacturer.id}`, pub: `/manufacturers/${doc.manufacturer.slug}` }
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

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-6 min-w-0">
          <Card title={draft ? "Working Draft" : "Start a New Draft"}>
            {draft?.origin === "AI_ASSISTED" && (
              <div className="mb-3"><Notice tone="warn">This draft was AI-assisted. Check every fact against the record before publishing.</Notice></div>
            )}
            {!draft && live && <p className="text-xs text-ink-3 mb-2">Editing starts from the published text. Saving creates a new draft; the public page is unchanged until you publish.</p>}
            <DraftEditor
              action={saveDraftAction.bind(null, id)}
              initialBody={draft?.body ?? live?.body ?? ""}
              initialSummary={draft?.summary ?? ""}
              dirtyFrom={live?.body ?? null}
            />
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Publication">
            <div className="text-sm space-y-2">
              <div>
                Public: {live ? <Pill tone="ok">published {stamp(live.approvedAt)}</Pill> : <Pill>not published</Pill>}
              </div>
              {live && <div className="text-xs text-ink-3">Approved by {live.approvedBy?.name ?? "—"}</div>}
              {draft ? (
                <div className="space-y-2 pt-2 border-t border-rule">
                  <div>Draft saved {stamp(draft.updatedAt)} {draft.origin === "AI_ASSISTED" && <Pill tone="bad">AI-assisted</Pill>}{draft.origin === "IMPORTED" && <Pill tone="warn">Imported</Pill>}</div>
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

          <Card title="Details">
            {attached && (
              <p className="text-sm mb-3">About: <Link className="link" href={attached.admin}>{attached.label}</Link></p>
            )}
            <AdminForm action={updateMetaAction.bind(null, id)} submitLabel="Save details" compact>
              <TextField name="title" label="Title" required defaultValue={doc.title} />
              {doc.kind === "ARTICLE" && (
                <FieldRow>
                  <TextField name="slug" label="URL slug" defaultValue={doc.slug} />
                  <TextField name="inUniverseDate" label="Dateline" type="date" defaultValue={toDateInput(doc.inUniverseDate)} />
                </FieldRow>
              )}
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
          </Card>
        </div>
      </div>
    </>
  );
}
