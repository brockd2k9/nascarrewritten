import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, TextArea, TextField } from "@/components/admin/fields";
import type { Manufacturer } from "@/generated/prisma/client";
import type { ActionState } from "@/lib/validation/form";

export function ManufacturerForm({ action, make }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; make?: Manufacturer }) {
  return (
    <AdminForm action={action} reasonField={!!make} submitLabel={make ? "Save manufacturer" : "Create manufacturer"}>
      <FieldRow cols={3}>
        <TextField name="name" label="Name" required defaultValue={make?.name} />
        <TextField name="country" label="Country" defaultValue={make?.country} />
        <TextField name="slug" label="URL slug" defaultValue={make?.slug} hint="Blank = generated." />
      </FieldRow>
      <FieldRow cols={3}>
        <NumberField name="firstYear" label="First season in the series" defaultValue={make?.firstYear} hint="Canon participation. Blank = not established." />
        <NumberField name="lastYear" label="Last season in the series" defaultValue={make?.lastYear} hint="Blank = still competing or unknown." />
      </FieldRow>
      <TextArea name="notes" label="Notes (admin only)" defaultValue={make?.notes} />
    </AdminForm>
  );
}
