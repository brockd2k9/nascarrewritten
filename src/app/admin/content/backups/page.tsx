import { ActionButton } from "@/components/admin/ActionButton";
import { restoreBatchAction } from "./actions";
import { Card, PageHeader, SavedNotice } from "@/components/admin/ui";
import { surveyArticles } from "@/domain/article-cleanup";
import { db } from "@/lib/db";

export const metadata = { title: "Article Backups" };

/** Backups taken before articles were deleted, with restore; and what 1987–1991 still holds. */
export default async function ArticleBackupsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const [backups, survey] = await Promise.all([
    db.contentBackup.findMany({ orderBy: [{ deletedAt: "desc" }, { title: "asc" }], select: { id: true, batch: true, title: true, slug: true, deletedAt: true, restoredAt: true, snapshot: true } }),
    surveyArticles(db, 1987, 1991),
  ]);
  const batches = [...new Set(backups.map((b) => b.batch))];
  return (
    <>
      <PageHeader title="Article Backups" kicker="Recaps, bios & articles · admin only" back={{ href: "/admin/content", label: "Content" }} />
      <SavedNotice saved={saved} />
      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="1987–1991 Articles Now">
          <p className="text-sm">
            {survey.toDelete.length} articles dated 1987–1991 are in the archive. {survey.ambiguous.length} articles cannot be dated with certainty and are never deleted
            automatically.
          </p>
          {survey.ambiguous.length > 0 && (
            <table className="agate mt-2">
              <thead><tr><th>Ambiguous article</th><th>Why</th></tr></thead>
              <tbody>{survey.ambiguous.map((a) => <tr key={a.id}><td>{a.title}</td><td className="text-xs">{a.reason}</td></tr>)}</tbody>
            </table>
          )}
        </Card>
        <div className="space-y-6">
          {batches.length === 0 && <Card title="Backups"><p className="text-sm text-ink-3">No articles have been deleted with a backup.</p></Card>}
          {batches.map((batch) => {
            const rows = backups.filter((b) => b.batch === batch);
            const open = rows.filter((b) => !b.restoredAt).length;
            return (
              <Card key={batch} title={batch} actions={open > 0 ? <ActionButton action={restoreBatchAction.bind(null, batch)} label={`Restore ${open}`} variant="secondary" confirm={`Restore ${open} articles from ${batch}?`} /> : undefined}>
                <p className="mb-2 text-xs text-ink-3">{rows.length} articles backed up on {rows[0]!.deletedAt.toISOString().slice(0, 10)}; {rows.length - open} restored.</p>
                <table className="agate">
                  <thead><tr><th>Title</th><th>Dateline</th><th>State</th></tr></thead>
                  <tbody>
                    {rows.map((b) => (
                      <tr key={b.id}>
                        <td>{b.title}</td>
                        <td className="text-xs">{String((b.snapshot as { inUniverseDate?: string | null }).inUniverseDate ?? "—").slice(0, 10)}</td>
                        <td className="text-xs">{b.restoredAt ? `restored ${b.restoredAt.toISOString().slice(0, 10)}` : "deleted"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            );
          })}
        </div>
      </div>
    </>
  );
}
