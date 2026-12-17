import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, Select, TextArea, TextField } from "@/components/admin/fields";
import type { Team } from "@/generated/prisma/client";
import { enumOptions } from "@/lib/admin-actions";
import { ENUMS } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";

export function TeamForm({ action, team }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; team?: Team }) {
  return (
    <AdminForm action={action} reasonField={!!team} submitLabel={team ? "Save team" : "Create team"}>
      <FieldRow>
        <TextField name="name" label="Name" required defaultValue={team?.name} />
        <TextField name="slug" label="URL slug" defaultValue={team?.slug} hint="Blank = generated from the name." />
      </FieldRow>
      <FieldRow cols={3}>
        <NumberField name="foundedYear" label="Founded" defaultValue={team?.foundedYear} />
        <NumberField name="closedYear" label="Closed" defaultValue={team?.closedYear} />
        <TextField name="baseLocation" label="Base" defaultValue={team?.baseLocation} placeholder="e.g. Level Cross, N.C." />
      </FieldRow>
      <Select name="canonStatus" label="Canon status (admin only)" options={enumOptions(ENUMS.canon)} defaultValue={team?.canonStatus ?? "UNREVIEWED"} />
      <TextArea name="notes" label="Notes (admin only)" defaultValue={team?.notes} />
    </AdminForm>
  );
}
