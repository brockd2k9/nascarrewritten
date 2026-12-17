import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, Select, TextArea, TextField } from "@/components/admin/fields";
import type { Track } from "@/generated/prisma/client";
import { enumOptions } from "@/lib/admin-actions";
import { ENUMS } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";

export function TrackForm({ action, track }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; track?: Track }) {
  return (
    <AdminForm action={action} reasonField={!!track} submitLabel={track ? "Save track" : "Create track"}>
      <FieldRow>
        <TextField name="name" label="Name" required defaultValue={track?.name} hint="Name as of the universe date. Earlier names go in the name history." />
        <TextField name="slug" label="URL slug" defaultValue={track?.slug} hint="Blank = generated from the name." />
      </FieldRow>
      <FieldRow cols={3}>
        <TextField name="city" label="City" defaultValue={track?.city} />
        <TextField name="state" label="State" defaultValue={track?.state} />
        <TextField name="country" label="Country" defaultValue={track?.country ?? "USA"} />
      </FieldRow>
      <FieldRow cols={3}>
        <NumberField name="openedYear" label="Opened" defaultValue={track?.openedYear} />
        <NumberField name="closedYear" label="Closed" defaultValue={track?.closedYear} placeholder="Blank = open/unknown" />
        <Select name="canonStatus" label="Canon status (admin only)" options={enumOptions(ENUMS.canon)} defaultValue={track?.canonStatus ?? "UNREVIEWED"} />
      </FieldRow>
      <TextArea name="notes" label="Notes (admin only)" defaultValue={track?.notes} />
    </AdminForm>
  );
}
