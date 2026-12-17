import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, Hidden, NumberField, Select, TextArea, TextField } from "@/components/admin/fields";
import type { TrackLayout } from "@/generated/prisma/client";
import { enumOptions } from "@/lib/admin-actions";
import { ENUMS } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";

export function LayoutForm({ action, trackId, layout }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; trackId: string; layout?: TrackLayout }) {
  return (
    <AdminForm action={action} compact={!layout} reasonField={!!layout} submitLabel={layout ? "Save layout" : "Add layout"}>
      <Hidden name="trackId" value={trackId} />
      <FieldRow>
        <TextField name="name" label="Layout name" required defaultValue={layout?.name} placeholder="e.g. Original half-mile dirt oval" />
        <NumberField name="lengthMiles" label="Length (miles)" decimal defaultValue={layout?.lengthMiles?.toString()} />
      </FieldRow>
      <FieldRow cols={3}>
        <Select name="surface" label="Surface" options={enumOptions(ENUMS.surface)} defaultValue={layout?.surface ?? "UNKNOWN"} />
        <Select name="shape" label="Shape" options={enumOptions(ENUMS.shape)} defaultValue={layout?.shape ?? "UNKNOWN"} />
        <TextField name="banking" label="Banking" defaultValue={layout?.banking} placeholder="e.g. 31° turns" />
      </FieldRow>
      <FieldRow>
        <NumberField name="validFrom" label="Used from (year)" defaultValue={layout?.validFrom} />
        <NumberField name="validTo" label="Used until (year)" defaultValue={layout?.validTo} />
      </FieldRow>
      {layout && <TextArea name="notes" label="Notes" defaultValue={layout.notes} rows={2} />}
    </AdminForm>
  );
}
