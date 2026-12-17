import { PageHeader } from "@/components/admin/ui";
import { createPointsSystemAction } from "../actions";
import { PointsSystemForm } from "../PointsSystemForm";

export const metadata = { title: "New points system" };

export default function NewPointsSystemPage() {
  return (
    <>
      <PageHeader title="New Points System" back={{ href: "/admin/points-systems", label: "Points systems" }} />
      <div className="max-w-3xl"><PointsSystemForm action={createPointsSystemAction} /></div>
    </>
  );
}
