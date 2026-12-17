import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { PageHeader, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { deleteDivergenceAction, updateDivergenceAction } from "../actions";
import { DivergenceForm } from "../DivergenceForm";

export default async function EditDivergencePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const note = await db.divergenceNote.findUnique({ where: { id } });
  if (!note) notFound();
  return (
    <>
      <PageHeader
        title={note.title}
        kicker="Divergence ledger"
        back={{ href: "/admin/divergence", label: "Divergence ledger" }}
        actions={<ActionButton action={deleteDivergenceAction.bind(null, id)} label="Delete" confirm="Delete this ledger entry?" />}
      />
      <SavedNotice saved={saved} />
      <div className="max-w-3xl"><DivergenceForm action={updateDivergenceAction.bind(null, id)} note={note} /></div>
    </>
  );
}
