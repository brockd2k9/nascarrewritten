import { PageHeader } from "@/components/admin/ui";
import { createEraAction } from "../../actions";
import { EraForm } from "../../EraForm";

export const metadata = { title: "New Era" };

export default function NewEraPage() {
  return (
    <>
      <PageHeader title="New Era" kicker="Simulation Center · admin only" back={{ href: "/admin/simulation/eras", label: "Historical Eras" }} />
      <div className="max-w-5xl"><EraForm action={createEraAction} /></div>
    </>
  );
}
