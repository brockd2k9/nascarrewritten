import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, Select, TextArea, TextField } from "@/components/admin/fields";
import type { DivergenceNote } from "@/generated/prisma/client";
import { enumOptions } from "@/lib/admin-actions";
import { ENUMS } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";

const ENTITY_TYPES = ["Season", "Race", "RaceEntry", "Person", "Team", "Track", "Manufacturer"].map((v) => ({ value: v, label: v }));

export function DivergenceForm({ action, note }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; note?: DivergenceNote }) {
  return (
    <AdminForm action={action} reasonField={!!note} submitLabel={note ? "Save note" : "Add to ledger"}>
      <FieldRow cols={3}>
        <TextField name="title" label="Title" required defaultValue={note?.title} className="md:col-span-2" />
        <NumberField name="year" label="Year" defaultValue={note?.year} />
      </FieldRow>
      <FieldRow cols={3}>
        <Select name="status" label="Classification" options={enumOptions(ENUMS.canon)} defaultValue={note?.status ?? "ALTERED"} />
        <Select name="entityType" label="Concerns (type)" options={ENTITY_TYPES} placeholder="— General —" defaultValue={note?.entityType} />
        <TextField name="entityId" label="Record ID" defaultValue={note?.entityId} hint="Optional: the ID from the record's admin URL." />
      </FieldRow>
      <TextArea name="realWorldOutcome" label="What happened in real history" defaultValue={note?.realWorldOutcome} rows={3} />
      <TextArea name="alternateOutcome" label="What happens in this universe" required defaultValue={note?.alternateOutcome} rows={3} />
      <TextArea name="rationale" label="Why (story rationale)" defaultValue={note?.rationale} rows={3} />
      <TextArea name="consequences" label="Downstream consequences to keep consistent" defaultValue={note?.consequences} rows={4} />
    </AdminForm>
  );
}
