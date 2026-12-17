import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { Select, TextField } from "@/components/admin/fields";
import { Card, PageHeader, SavedNotice } from "@/components/admin/ui";
import { mediaUrl, photoCredit, UNKNOWN_CREDIT } from "@/editorial/media-format";
import { REF_INCLUDE, refOf } from "@/editorial/refs";
import { db } from "@/lib/db";
import { toDateInput } from "@/lib/dates";
import { deleteMediaAction, placeMediaAction, unplaceMediaAction, updateMediaAction } from "../actions";
import { MediaFields } from "../MediaFields";

export default async function MediaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const m = await db.mediaAsset.findUnique({
    where: { id },
    include: { links: { orderBy: { sortOrder: "asc" }, include: { ...REF_INCLUDE, document: { select: { id: true, title: true, slug: true } } } }, uploadedBy: { select: { name: true } } },
  });
  if (!m) notFound();
  const inText = await db.contentRevision.findMany({
    where: { body: { contains: `media:${m.slug}` }, status: { in: ["DRAFT", "PENDING_REVIEW", "PUBLISHED"] } },
    select: { status: true, document: { select: { id: true, title: true } } },
  });
  return (
    <>
      <PageHeader
        title={m.title}
        kicker="Media Library"
        back={{ href: "/admin/media", label: "Media Library" }}
        actions={<ActionButton action={deleteMediaAction.bind(null, id)} label="Delete image" confirm="Delete this image and all its placements?" />}
      />
      <SavedNotice saved={saved} />
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="space-y-6 min-w-0">
          <figure className="border border-rule bg-paper p-3">
            <img src={mediaUrl(m)} alt={m.title} className="max-w-full max-h-[32rem] mx-auto" />
            <figcaption className="text-sm mt-2">
              {m.caption ?? <span className="italic text-ink-3">No caption.</span>}
              <span className="block text-xs text-ink-3 italic">{photoCredit(m) ?? UNKNOWN_CREDIT}</span>
            </figcaption>
          </figure>
          <Card title="Details">
            <AdminForm action={updateMediaAction.bind(null, id)} submitLabel="Save">
              <MediaFields m={{ ...m, date: toDateInput(m.date) }} />
            </AdminForm>
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="File">
            <dl className="text-xs grid grid-cols-[7rem_1fr] gap-y-1">
              <dt className="text-ink-3">Original name</dt><dd className="break-all">{m.originalFilename}</dd>
              <dt className="text-ink-3">Type</dt><dd>{m.mimeType}</dd>
              <dt className="text-ink-3">Size</dt><dd>{(m.bytes / 1024).toFixed(0)} KB{m.width ? ` · ${m.width}×${m.height}` : ""}</dd>
              <dt className="text-ink-3">Uploaded</dt><dd>{m.createdAt.toISOString().slice(0, 10)} by {m.uploadedBy?.name ?? "—"}</dd>
              <dt className="text-ink-3">In text</dt><dd className="font-mono">{`{{photo media:${m.slug}}}`}</dd>
            </dl>
          </Card>
          <Card title="Placements">
            <ul className="text-sm space-y-1 mb-3">
              {m.links.length === 0 && inText.length === 0 && <li className="text-ink-3 italic">Not used anywhere yet.</li>}
              {m.links.map((l) => {
                const r = refOf(l);
                return (
                  <li key={l.id} className="flex items-center justify-between gap-2">
                    <span>
                      {r?.href ? <Link className="link" href={r.href}>{r.label}</Link> : r?.label} <span className="text-xs text-ink-3">{l.role === "PRIMARY" ? "lead" : "gallery"}</span>
                    </span>
                    <ActionButton action={unplaceMediaAction.bind(null, id, l.id)} label="Remove" variant="secondary" />
                  </li>
                );
              })}
              {inText.map((t, n) => (
                <li key={n} className="text-xs">In the text of <Link className="link" href={`/admin/content/${t.document.id}`}>{t.document.title}</Link> ({t.status.toLowerCase()})</li>
              ))}
            </ul>
            <AdminForm action={placeMediaAction.bind(null, id)} submitLabel="Place" compact>
              <TextField name="ref" label="On the page of" placeholder="driver:slug · race:1987/slug · track:slug" />
              <Select name="role" label="As" defaultValue="GALLERY" options={[{ value: "GALLERY", label: "Gallery photo" }, { value: "PRIMARY", label: "Lead photo" }]} />
              <TextField name="caption" label="Caption on that page" hint="Optional" />
            </AdminForm>
          </Card>
        </div>
      </div>
    </>
  );
}
