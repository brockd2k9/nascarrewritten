import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, Select } from "@/components/admin/fields";
import { label } from "@/components/admin/simulation";
import { PageHeader } from "@/components/admin/ui";
import { personOptions } from "@/lib/admin-options";
import { createConsequenceAction } from "../../actions";
import { ConsequenceFields } from "../../ConsequenceFields";

export const metadata = { title: "Record a Consequence" };

const KINDS = ["RELATIONSHIP_CHANGE", "NEW_RELATIONSHIP", "RATING_CHANGE", "DRIVER_TEAM_CHANGE", "DRIVER_RETIREMENT", "TEAM_ENTRY", "TEAM_CLOSURE", "MANUFACTURER_CHANGE", "CHAMPIONSHIP_IMPACT", "DISCIPLINARY", "STORYLINE_BEAT", "SAFETY_MEASURE", "TEAM_SALE", "SPONSORSHIP", "RULE_CHANGE", "TRACK_CHANGE", "CREW_CHIEF_CHANGE", "OTHER"];

export default async function NewConsequencePage() {
  const people = (await personOptions()).map((p) => ({ value: p.id, label: p.label }));
  return (
    <>
      <PageHeader title="Record a Consequence" kicker="Simulation Center · admin only" back={{ href: "/admin/simulation/consequences", label: "Consequence Review" }} />
      <div className="max-w-3xl">
        <p className="text-sm text-ink-2 mb-4">A development an administrator wants considered. It goes through the same review as a simulator proposal and changes nothing until approved.</p>
        <AdminForm action={createConsequenceAction} submitLabel="Record proposal">
          <FieldRow cols={3}>
            <Select name="kind" label="Kind" options={KINDS.map((k) => ({ value: k, label: label(k) }))} />
            <Select name="personId" label="Person" placeholder="—" options={people} />
            <Select name="person2Id" label="Second person" placeholder="—" options={people} />
          </FieldRow>
          <ConsequenceFields />
        </AdminForm>
      </div>
    </>
  );
}
