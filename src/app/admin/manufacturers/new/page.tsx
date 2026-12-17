import { PageHeader } from "@/components/admin/ui";
import { createManufacturerAction } from "../actions";
import { ManufacturerForm } from "../ManufacturerForm";

export const metadata = { title: "New manufacturer" };

export default function NewManufacturerPage() {
  return (
    <>
      <PageHeader title="New Manufacturer" back={{ href: "/admin/manufacturers", label: "Manufacturers" }} />
      <div className="max-w-3xl"><ManufacturerForm action={createManufacturerAction} /></div>
    </>
  );
}
