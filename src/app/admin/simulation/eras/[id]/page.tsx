import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { PageHeader, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import type { EraSettings } from "@/simulation/era";
import { deleteEraAction, updateEraAction } from "../../actions";
import { EraForm } from "../../EraForm";

export default async function EraPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const era = await db.simEra.findUnique({ where: { id } });
  if (!era) notFound();
  return (
    <>
      <PageHeader
        title={era.name}
        kicker={`Era · ${era.startYear}–${era.endYear} · admin only`}
        back={{ href: "/admin/simulation/eras", label: "Historical Eras" }}
        actions={<ActionButton action={deleteEraAction.bind(null, id)} label="Delete" confirm="Delete this era? Stored simulations keep the copy they used." />}
      />
      <SavedNotice saved={saved} />
      <div className="max-w-5xl">
        <EraForm action={updateEraAction.bind(null, id)} era={{ ...era, settings: era.settings as EraSettings }} />
        <p className="text-xs text-ink-3 mt-3">Changing an era never changes a stored simulation: each run keeps a copy of the settings it used.</p>
      </div>
    </>
  );
}
