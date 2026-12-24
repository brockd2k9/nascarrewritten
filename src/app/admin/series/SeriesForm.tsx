import { AdminForm } from "@/components/admin/AdminForm";
import { Checkbox, FieldRow, NumberField, TextArea, TextField } from "@/components/admin/fields";
import type { Series } from "@/generated/prisma/client";
import type { ActionState } from "@/lib/validation/form";

export function SeriesForm({ action, series }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; series?: Series }) {
  return (
    <AdminForm action={action} reasonField={!!series} submitLabel={series ? "Save series" : "Create series"}>
      <FieldRow>
        <TextField name="name" label="Name" required defaultValue={series?.name} hint="Current or canonical name. Historical names go in the name history." />
        <TextField name="shortName" label="Short name" defaultValue={series?.shortName} />
      </FieldRow>
      <FieldRow>
        <TextField name="slug" label="URL slug" defaultValue={series?.slug} hint="Blank = generated from the name." />
        <NumberField name="sortOrder" label="Sort order" defaultValue={series?.sortOrder} />
      </FieldRow>
      <Checkbox name="isPremier" label="Premier series" hint="The Cup series. The Grand National series has its own section and record book; any other series is not on the public site." defaultChecked={series?.isPremier} />
      <TextArea name="description" label="Description (admin notes)" defaultValue={series?.description} />
    </AdminForm>
  );
}
