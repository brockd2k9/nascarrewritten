import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { PageHeader, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { eventFromDivergenceAction } from "../../timeline/actions";
import { deleteDivergenceAction, updateDivergenceAction } from "../actions";
import { DivergenceForm } from "../DivergenceForm";

export default async function EditDivergencePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const note = await db.divergenceNote.findUnique({ where: { id }, include: { timelineEvents: { select: { id: true, title: true, isPublic: true } } } });
  if (!note) notFound();
  return (
    <>
      <PageHeader
        title={note.title}
        kicker="Divergence ledger"
        back={{ href: "/admin/divergence", label: "Divergence ledger" }}
        actions={
          <>
            <ActionButton action={eventFromDivergenceAction.bind(null, id)} label="Start a timeline event" variant="secondary" />
            <ActionButton action={deleteDivergenceAction.bind(null, id)} label="Delete" confirm="Delete this ledger entry?" />
          </>
        }
      />
      <SavedNotice saved={saved} />
      {note.timelineEvents.length > 0 && (
        <p className="text-sm mb-4">
          On the timeline as:{" "}
          {note.timelineEvents.map((e, n) => (
            <span key={e.id}>{n > 0 && ", "}<Link className="link" href={`/admin/timeline/${e.id}`}>{e.title}</Link>{e.isPublic ? "" : " (hidden)"}</span>
          ))}
        </p>
      )}
      <div className="max-w-3xl"><DivergenceForm action={updateDivergenceAction.bind(null, id)} note={note} /></div>
    </>
  );
}
