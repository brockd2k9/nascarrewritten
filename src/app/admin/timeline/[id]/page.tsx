import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { Card, Notice, PageHeader, SavedNotice } from "@/components/admin/ui";
import { REF_INCLUDE, refOf } from "@/editorial/refs";
import { db } from "@/lib/db";
import { toDateInput } from "@/lib/dates";
import { deleteTimelineEventAction, updateTimelineEventAction } from "../actions";
import { TimelineFields } from "../TimelineFields";

export default async function TimelineEventPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const e = await db.timelineEvent.findUnique({
    where: { id },
    include: {
      person: REF_INCLUDE.person,
      person2: REF_INCLUDE.person,
      team: REF_INCLUDE.team,
      track: REF_INCLUDE.track,
      manufacturer: REF_INCLUDE.manufacturer,
      season: REF_INCLUDE.season,
      race: REF_INCLUDE.race,
      document: { select: { id: true, title: true, slug: true } },
      divergenceNote: { select: { id: true, title: true } },
    },
  });
  if (!e) notFound();
  const links = [refOf({ team: e.team }), refOf({ track: e.track }), refOf({ manufacturer: e.manufacturer }), refOf({ season: e.season }), refOf({ race: e.race }), e.document?.slug ? { ref: `document:${e.document.slug}` } : null]
    .filter(Boolean)
    .map((r) => r!.ref)
    .join(", ");
  return (
    <>
      <PageHeader
        title={e.title}
        kicker={`Timeline · ${e.year}`}
        back={{ href: "/admin/timeline", label: "Timeline" }}
        actions={<ActionButton action={deleteTimelineEventAction.bind(null, id)} label="Delete" confirm="Delete this timeline event?" />}
      />
      <SavedNotice saved={saved} />
      {e.divergenceNote && (
        <div className="mb-4">
          <Notice tone="warn">
            Started from the divergence note <Link className="link" href={`/admin/divergence/${e.divergenceNote.id}`}>{e.divergenceNote.title}</Link>. The ledger stays private; check that
            this wording reads as plain history before making it public.
          </Notice>
        </div>
      )}
      <Card title="Event">
        <AdminForm action={updateTimelineEventAction.bind(null, id)} submitLabel="Save">
          <TimelineFields
            e={{
              year: e.year,
              date: e.datePrecision === "DAY" ? toDateInput(e.date) : undefined,
              category: e.category,
              title: e.title,
              description: e.description,
              importance: e.importance,
              isPublic: e.isPublic,
              person: e.person ? `driver:${e.person.slug}` : undefined,
              person2: e.person2 ? `driver:${e.person2.slug}` : undefined,
              links,
            }}
          />
        </AdminForm>
      </Card>
    </>
  );
}
