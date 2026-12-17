import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, TextArea, TextField } from "@/components/admin/fields";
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
      <TextArea name="notes" label="Notes (admin only)" defaultValue={make?.notes} />
    </AdminForm>
  );
}
