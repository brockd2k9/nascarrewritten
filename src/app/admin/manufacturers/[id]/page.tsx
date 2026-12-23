import { ResearchPanel } from "@/components/admin/ResearchPanel";
import { ProfilePictureCard } from "@/components/admin/ProfilePictureCard";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, Hidden, NumberField, TextField } from "@/components/admin/fields";
import { Card, EmptyRow, PageHeader, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { yearRange } from "@/lib/format";
import { addCarModelAction, deleteCarModelAction, deleteManufacturerAction, updateManufacturerAction } from "../actions";
import { ManufacturerForm } from "../ManufacturerForm";

export default async function EditManufacturerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const make = await db.manufacturer.findUnique({
    where: { id },
    include: { models: { orderBy: [{ firstYear: "asc" }, { name: "asc" }], include: { _count: { select: { entries: true } } } } },
  });
  if (!make) notFound();
  const history = await db.contentDocument.findFirst({ where: { kind: "MANUFACTURER_HISTORY", manufacturerId: id }, select: { id: true } });
  return (
    <>
      <PageHeader
        title={make.name}
        kicker="Manufacturer"
        back={{ href: "/admin/manufacturers", label: "Manufacturers" }}
        actions={
          <>
            <Link className="btn btn-secondary" href={`/manufacturers/${make.slug}`} target="_blank">Public page ↗</Link>
            <Link className="btn btn-secondary" href={history ? `/admin/content/${history.id}` : `/admin/content/new?kind=MANUFACTURER_HISTORY&target=${id}`}>
              {history ? "Edit history" : "Write history"}
            </Link>
            <ActionButton action={deleteManufacturerAction.bind(null, id)} label="Delete" confirm="Delete this manufacturer?" />
          </>
        }
      />
      <SavedNotice saved={saved} />
      <div className="grid gap-6 xl:grid-cols-2">
        <ManufacturerForm action={updateManufacturerAction.bind(null, id)} make={make} />
        <div className="space-y-6">
        <ProfilePictureCard field="manufacturerId" id={id} name={make.name} back={`/admin/manufacturers/${id}`} />
        <Card title="Models">
          <table className="agate mb-4">
            <thead><tr><th>Model</th><th>Years</th><th className="r">Entries</th><th></th></tr></thead>
            <tbody>
              {make.models.length === 0 && <EmptyRow cols={4}>No models yet.</EmptyRow>}
              {make.models.map((m) => (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td className="num">{yearRange(m.firstYear, m.lastYear) ?? "—"}</td>
                  <td className="r">{m._count.entries}</td>
                  <td className="r"><ActionButton action={deleteCarModelAction.bind(null, m.id, id)} label="Remove" confirm="Remove this model?" /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <AdminForm action={addCarModelAction} submitLabel="Add model" compact>
            <Hidden name="manufacturerId" value={id} />
            <TextField name="name" label="Model" required placeholder="e.g. Hornet" />
            <FieldRow>
              <NumberField name="firstYear" label="First year raced" />
              <NumberField name="lastYear" label="Last year raced" />
            </FieldRow>
          </AdminForm>
        </Card>
        </div>
      </div>
      <div className="mt-6 max-w-3xl">
        <ResearchPanel field="manufacturerId" id={id} />
      </div>
    </>
  );
}
