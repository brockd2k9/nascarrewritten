import { AdminForm } from "@/components/admin/AdminForm";
import { STORYLINE_KIND_LABEL } from "@/components/admin/canon";
import { FieldRow, NumberField, Select, TextArea, TextField } from "@/components/admin/fields";
import type { Storyline } from "@/generated/prisma/client";
import { CANON_ENUMS } from "@/lib/validation/canon";
import type { ActionState } from "@/lib/validation/form";

export function StorylineForm({ action, storyline, defaults }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; storyline?: Storyline; defaults?: { startYear?: number } }) {
  return (
    <AdminForm action={action} reasonField={storyline?.decision === "APPROVED"} submitLabel={storyline ? "Save storyline" : "Propose storyline"}>
      <FieldRow cols={3}>
        <Select name="kind" label="Kind" options={CANON_ENUMS.storylineKind.map((k) => ({ value: k, label: STORYLINE_KIND_LABEL[k] ?? k }))} defaultValue={storyline?.kind ?? "RIVALRY"} />
        <TextField name="title" label="Title" required defaultValue={storyline?.title} className="md:col-span-2" />
      </FieldRow>
      <FieldRow cols={3}>
        <NumberField name="startYear" label="Begins" required defaultValue={storyline?.startYear ?? defaults?.startYear} />
        <NumberField name="endYear" label="Ends" defaultValue={storyline?.endYear} hint="Blank while it is still open." />
      </FieldRow>
      <TextArea name="summary" label="What it is (canon once approved)" defaultValue={storyline?.summary} rows={3} />
      <TextArea name="notes" label="Working notes: why it exists, where it could lead (private)" defaultValue={storyline?.notes} rows={3} hint="Possibilities only. Nothing here becomes canon until it is recorded as a beat and approved." />
    </AdminForm>
  );
}
