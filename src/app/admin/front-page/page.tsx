import Link from "next/link";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { Select, TextArea, TextField } from "@/components/admin/fields";
import { Card, PageHeader, SavedNotice } from "@/components/admin/ui";
import { REF_INCLUDE, refOf } from "@/editorial/refs";
import { db } from "@/lib/db";
import { humanize } from "@/lib/format";
import { createFeatureAction, deleteFeatureAction } from "./actions";

export const metadata = { title: "Front Page" };

const KINDS = ["FEATURED_STORY", "DRIVER_SPOTLIGHT", "RACE_OF_THE_WEEK", "PHOTO_FEATURE", "SEASON_RETROSPECTIVE", "CHAMPIONSHIP_FEATURE", "RIVALRY"];
const HINT: Record<string, string> = {
  FEATURED_STORY: "document:slug (an article) — or mark any text “Feature on the front page”",
  DRIVER_SPOTLIGHT: "driver:slug",
  RACE_OF_THE_WEEK: "race:YEAR/slug — when empty, the site picks a race run this week in history",
  PHOTO_FEATURE: "an image slug — or mark images “Photo feature” in the library",
  SEASON_RETROSPECTIVE: "season:YEAR",
  CHAMPIONSHIP_FEATURE: "season:YEAR or document:slug",
  RIVALRY: "document:slug",
};

export default async function FrontPageAdmin({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const slots = await db.featureSlot.findMany({
    orderBy: [{ kind: "asc" }, { sortOrder: "asc" }],
    include: { ...REF_INCLUDE, document: { select: { id: true, title: true, slug: true } }, media: { select: { title: true, slug: true } } },
  });
  return (
    <>
      <PageHeader title="Front Page" kicker="Editorial" actions={<Link className="btn btn-secondary" href="/" target="_blank">View front page ↗</Link>} />
      <SavedNotice saved={saved} />
      <p className="text-sm text-ink-3 mb-4 max-w-3xl">
        Choose what the front page features. Every slot points at a record or a published text, so the front page never shows anything the archive does not hold. Empty slots fall
        back to the archive itself: the latest published stories, this day in history, the most recent champion.
      </p>
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="space-y-4">
          {KINDS.map((k) => {
            const rows = slots.filter((s) => s.kind === k);
            return (
              <Card key={k} title={humanize(k)}>
                {rows.length === 0 ? (
                  <p className="text-sm text-ink-3 italic">Automatic.</p>
                ) : (
                  <ul className="text-sm space-y-1">
                    {rows.map((s) => {
                      const r = refOf(s);
                      return (
                        <li key={s.id} className="flex items-center justify-between gap-2">
                          <span>
                            {s.headline ?? r?.label ?? s.media?.title}
                            {r && s.headline && <span className="text-xs text-ink-3"> · {r.label}</span>}
                            {s.media && <span className="text-xs text-ink-3"> · photo {s.media.slug}</span>}
                          </span>
                          <ActionButton action={deleteFeatureAction.bind(null, s.id)} label="Remove" variant="secondary" />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
            );
          })}
        </div>
        <Card title="Add a Feature">
          <AdminForm action={createFeatureAction} submitLabel="Add">
            <Select name="kind" label="Slot" defaultValue="FEATURED_STORY" options={KINDS.map((k) => ({ value: k, label: humanize(k) }))} />
            <TextField name="ref" label="Record" placeholder="document:slug · driver:slug · race:1987/slug · season:1987" />
            <TextField name="media" label="Photo" placeholder="image slug" />
            <TextField name="headline" label="Headline" hint="Optional; defaults to the record's name" />
            <TextArea name="blurb" label="Blurb" rows={2} hint="Optional. Keep figures in the linked text, not here." />
          </AdminForm>
          <ul className="text-xs text-ink-3 mt-3 space-y-1">
            {KINDS.map((k) => <li key={k}><strong>{humanize(k)}:</strong> {HINT[k]}</li>)}
          </ul>
        </Card>
      </div>
    </>
  );
}
