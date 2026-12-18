import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { PageHeader, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { deleteResearchAction, updateResearchAction } from "../actions";
import { ResearchForm } from "../ResearchForm";

export default async function EditResearchPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const row = await db.researchReference.findUnique({ where: { id } });
  if (!row) notFound();
  return (
    <>
      <PageHeader
        title={row.title}
        kicker={row.kind === "NOTE" ? "Research note · admin only" : "Research source · admin only"}
        back={{ href: "/admin/research", label: "Research" }}
        actions={<ActionButton action={deleteResearchAction.bind(null, id)} label="Delete" confirm="Delete this research reference?" />}
      />
      <SavedNotice saved={saved} />
      <div className="max-w-4xl"><ResearchForm action={updateResearchAction.bind(null, id)} row={row} /></div>
    </>
  );
}
