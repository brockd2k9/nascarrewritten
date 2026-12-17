import { PageHeader } from "@/components/admin/ui";
import { createTeamAction } from "../actions";
import { TeamForm } from "../TeamForm";

export const metadata = { title: "New team" };

export default function NewTeamPage() {
  return (
    <>
      <PageHeader title="New Team" back={{ href: "/admin/teams", label: "Teams" }} />
      <div className="max-w-3xl"><TeamForm action={createTeamAction} /></div>
    </>
  );
}
