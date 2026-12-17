import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { updateLayoutAction } from "../../../actions";
import { LayoutForm } from "../../../LayoutForm";

export default async function EditLayoutPage({ params }: { params: Promise<{ id: string; layoutId: string }> }) {
  const { id, layoutId } = await params;
  const layout = await db.trackLayout.findFirst({ where: { id: layoutId, trackId: id }, include: { track: { select: { name: true } } } });
  if (!layout) notFound();
  return (
    <>
      <PageHeader title={layout.name} kicker={`${layout.track.name} — layout`} back={{ href: `/admin/tracks/${id}`, label: layout.track.name }} />
      <div className="max-w-3xl"><LayoutForm action={updateLayoutAction.bind(null, layoutId)} trackId={id} layout={layout} /></div>
    </>
  );
}
