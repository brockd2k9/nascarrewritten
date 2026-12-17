import { PageHeader } from "@/components/admin/ui";
import { createSeasonAction } from "../actions";
import { SeasonForm } from "../SeasonForm";

export const metadata = { title: "New season" };

export default function NewSeasonPage() {
  return (
    <>
      <PageHeader title="New Season" back={{ href: "/admin/seasons", label: "Seasons" }} />
      <div className="max-w-3xl"><SeasonForm action={createSeasonAction} /></div>
    </>
  );
}
