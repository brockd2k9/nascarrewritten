import { PageHeader } from "@/components/admin/ui";
import { createDivergenceAction } from "../actions";
import { DivergenceForm } from "../DivergenceForm";

export const metadata = { title: "New divergence" };

export default function NewDivergencePage() {
  return (
    <>
      <PageHeader title="New Ledger Entry" back={{ href: "/admin/divergence", label: "Divergence ledger" }} />
      <div className="max-w-3xl"><DivergenceForm action={createDivergenceAction} /></div>
    </>
  );
}
