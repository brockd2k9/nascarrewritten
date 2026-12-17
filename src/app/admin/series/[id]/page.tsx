import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, Hidden, NumberField, TextField } from "@/components/admin/fields";
import { Card, EmptyRow, PageHeader, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { yearRange } from "@/lib/format";
import { addSeriesNameAction, deleteSeriesAction, deleteSeriesNameAction, updateSeriesAction } from "../actions";
import { SeriesForm } from "../SeriesForm";

export default async function EditSeriesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const series = await db.series.findUnique({ where: { id }, include: { names: { orderBy: { startYear: "asc" } } } });
  if (!series) notFound();
  return (
    <>
      <PageHeader
        title={series.name}
        kicker="Series"
        back={{ href: "/admin/series", label: "Series" }}
        actions={<ActionButton action={deleteSeriesAction.bind(null, id)} label="Delete" confirm="Delete this series? This cannot be undone." />}
      />
      <SavedNotice saved={saved} />
      <div className="grid gap-6 lg:grid-cols-2">
        <SeriesForm action={updateSeriesAction.bind(null, id)} series={series} />
        <Card title="Name History">
          <p className="text-sm text-ink-3 mb-3">What the series was called in each era. Public season pages use the name in force that year.</p>
          <table className="agate mb-4">
            <thead><tr><th>Name</th><th>Years</th><th></th></tr></thead>
            <tbody>
              {series.names.length === 0 && <EmptyRow cols={3}>No name history yet.</EmptyRow>}
              {series.names.map((n) => (
                <tr key={n.id}>
                  <td>{n.name}</td>
                  <td className="num">{yearRange(n.startYear, n.endYear)}</td>
                  <td className="r"><ActionButton action={deleteSeriesNameAction.bind(null, n.id, id)} label="Remove" confirm="Remove this name?" /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <AdminForm action={addSeriesNameAction} submitLabel="Add name" compact>
            <Hidden name="seriesId" value={id} />
            <TextField name="name" label="Name" required />
            <FieldRow>
              <NumberField name="startYear" label="First year" required placeholder="e.g. 1949" />
              <NumberField name="endYear" label="Last year" placeholder="Blank = still in use" />
            </FieldRow>
          </AdminForm>
        </Card>
      </div>
    </>
  );
}
