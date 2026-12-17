import { PageHeader } from "@/components/admin/ui";
import { createPersonAction } from "../actions";
import { PersonForm } from "../PersonForm";

export const metadata = { title: "New person" };

export default function NewPersonPage() {
  return (
    <>
      <PageHeader title="New Person" back={{ href: "/admin/people", label: "Drivers & people" }} />
      <div className="max-w-3xl"><PersonForm action={createPersonAction} /></div>
    </>
  );
}
