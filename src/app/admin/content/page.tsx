import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { EmptyRow, PageHeader, Pill } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { humanize } from "@/lib/format";
import { ENUMS } from "@/lib/validation/entities";

export const metadata = { title: "Content" };

export default async function ContentAdmin({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind } = await searchParams;
  const where: Prisma.ContentDocumentWhereInput = kind && (ENUMS.contentKind as string[]).includes(kind) ? { kind: kind as (typeof ENUMS.contentKind)[number] } : {};
  const docs = await db.contentDocument.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    take: 300,
    include: { revisions: { where: { status: { in: ["DRAFT", "PENDING_REVIEW"] } }, select: { origin: true } } },
  });
  return (
    <>
      <PageHeader title="Recaps, Bios & Articles" kicker="Editorial" actions={<Link href="/admin/content/new" className="btn">New document</Link>} />
      <p className="text-sm text-ink-3 mb-4 max-w-3xl">
        Every document keeps a full revision history. Saving creates or updates a draft; nothing reaches the public site until
        you publish it. AI-assisted drafts always require your explicit approval.
      </p>
      <nav className="flex flex-wrap gap-1 mb-4 text-sm display">
        <Link href="/admin/content" className={`px-2 py-0.5 border ${!kind ? "bg-ink text-paper border-ink" : "border-rule"}`}>All</Link>
        {ENUMS.contentKind.map((k) => (
          <Link key={k} href={`/admin/content?kind=${k}`} className={`px-2 py-0.5 border ${kind === k ? "bg-ink text-paper border-ink" : "border-rule"}`}>{humanize(k)}</Link>
        ))}
      </nav>
      <table className="agate">
        <thead><tr><th>Title</th><th>Kind</th><th>Status</th><th>Updated</th></tr></thead>
        <tbody>
          {docs.length === 0 && <EmptyRow cols={4}>No documents yet.</EmptyRow>}
          {docs.map((d) => (
            <tr key={d.id}>
              <td><Link className="link font-semibold" href={`/admin/content/${d.id}`}>{d.title}</Link></td>
              <td className="text-xs">{humanize(d.kind)}</td>
              <td className="space-x-1">
                {d.publishedRevisionId ? <Pill tone="ok">published</Pill> : <Pill>unpublished</Pill>}
                {d.revisions.length > 0 && <Pill tone="warn">draft pending</Pill>}
                {d.revisions.some((r) => r.origin === "AI_ASSISTED") && <Pill tone="bad">AI — needs approval</Pill>}
              </td>
              <td className="text-xs text-ink-3 whitespace-nowrap">{d.updatedAt.toISOString().slice(0, 16).replace("T", " ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
