import { PageHeader } from "@/components/admin/ui";
import { createSeriesAction } from "../actions";
import { SeriesForm } from "../SeriesForm";

export const metadata = { title: "New series" };

export default function NewSeriesPage() {
  return (
    <>
      <PageHeader title="New Series" back={{ href: "/admin/series", label: "Series" }} />
      <div className="max-w-2xl"><SeriesForm action={createSeriesAction} /></div>
    </>
  );
}
