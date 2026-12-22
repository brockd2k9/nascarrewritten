import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { AdminForm } from "@/components/admin/AdminForm";
import { Card, PageHeader, Pill } from "@/components/admin/ui";
import { mediaUrl, photoCredit, UNKNOWN_CREDIT } from "@/editorial/media-format";
import { db } from "@/lib/db";
import { humanize } from "@/lib/format";
import { uploadMediaAction } from "./actions";
import { MEDIA_KINDS, MediaFields } from "./MediaFields";

export const metadata = { title: "Media Library" };

export default async function MediaLibrary({ searchParams }: { searchParams: Promise<{ kind?: string; q?: string; credit?: string }> }) {
  const { kind, q, credit } = await searchParams;
  const where: Prisma.MediaAssetWhereInput = {
    ...(kind && MEDIA_KINDS.includes(kind) ? { kind: kind as never } : {}),
    ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { caption: { contains: q, mode: "insensitive" } }, { slug: { contains: q } }] } : {}),
    ...(credit === "missing" ? { photographer: null, source: null } : {}),
  };
  const setting = await db.universeSetting.findUnique({ where: { id: 1 }, select: { defaultArticleMedia: { select: { id: true, title: true } } } });
  const media = await db.mediaAsset.findMany({ where, orderBy: [{ year: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }], take: 200, include: { _count: { select: { links: true } } } });
  return (
    <>
      <PageHeader title="Media Library" kicker="Editorial" />
      <p className="text-sm text-ink-3 mb-4 max-w-3xl">
        Photographs, advertisements and documents, each stored once and reused on any page. Credits and dates come only from the image&apos;s own documentation; nothing is
        filled in automatically.
      </p>
      <p className="text-sm mb-4 max-w-3xl">
        <span className="font-semibold">Default article picture:</span>{" "}
        {setting?.defaultArticleMedia ? (
          <Link className="link" href={`/admin/media/${setting.defaultArticleMedia.id}`}>{setting.defaultArticleMedia.title}</Link>
        ) : (
          <>the built-in NASCAR Rewritten graphic <a className="link" href="/default-article-picture.png" target="_blank">(view)</a></>
        )}
        <span className="text-ink-3"> · shown on articles with no photo whose driver has no article picture. Open an image to change it, or to make it a driver&apos;s article picture.</span>
      </p>
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="min-w-0">
          <form className="flex flex-wrap gap-2 mb-3">
            <input name="q" defaultValue={q} placeholder="Search title, caption, slug" className="field-input max-w-xs" />
            <select name="kind" defaultValue={kind ?? ""} className="field-input max-w-[12rem]">
              <option value="">All types</option>
              {MEDIA_KINDS.map((k) => <option key={k} value={k}>{humanize(k)}</option>)}
            </select>
            <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="credit" value="missing" defaultChecked={credit === "missing"} /> credit unknown</label>
            <button className="btn btn-secondary">Filter</button>
          </form>
          {media.length === 0 ? (
            <p className="text-sm text-ink-3 italic">No images{q || kind ? " match" : " yet"}.</p>
          ) : (
            <ul className="grid gap-4 grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {media.map((m) => (
                <li key={m.id} className="border border-rule bg-paper">
                  <Link href={`/admin/media/${m.id}`} className="block">
                    <img src={mediaUrl(m)} alt={m.title} className="w-full aspect-[4/3] object-cover bg-paper-2" />
                    <div className="p-2 text-xs">
                      <div className="font-semibold leading-snug">{m.title}</div>
                      <div className="text-ink-3">{humanize(m.kind)}{m.year ? ` · ${m.year}` : ""} · {m._count.links} placement{m._count.links === 1 ? "" : "s"}</div>
                      <div className="text-ink-3 italic truncate">{photoCredit(m) ?? UNKNOWN_CREDIT}</div>
                      <div className="mt-1 space-x-1">{!m.isPublic && <Pill tone="warn">private</Pill>}{m.featured && <Pill tone="ok">feature</Pill>}{setting?.defaultArticleMedia?.id === m.id && <Pill tone="ok">default article picture</Pill>}</div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Card title="Upload an Image">
          <AdminForm action={uploadMediaAction} submitLabel="Upload">
            <label className="block">
              <span className="display text-xs font-semibold tracking-wider text-ink-2">File <span className="text-red">*</span></span>
              <input type="file" name="file" accept="image/jpeg,image/png,image/gif,image/webp" className="mt-1 block text-sm" />
              <span className="block text-xs text-ink-3 mt-0.5">JPEG, PNG, GIF or WebP, up to 15 MB.</span>
            </label>
            <MediaFields />
          </AdminForm>
        </Card>
      </div>
    </>
  );
}
