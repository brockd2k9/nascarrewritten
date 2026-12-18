import { AdminForm } from "@/components/admin/AdminForm";
import { Checkbox, CheckboxGroup, FieldRow, Fieldset, NumberField, PartialDateField, Select, TextArea, TextField } from "@/components/admin/fields";
import type { Person } from "@/generated/prisma/client";
import { enumOptions } from "@/lib/admin-actions";
import { ENUMS } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";
import { partialDateInput } from "@/lib/validation/partial-date";

export function PersonForm({ action, person }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; person?: Person }) {
  return (
    <AdminForm action={action} reasonField={!!person} submitLabel={person ? "Save person" : "Create person"}>
      <Fieldset legend="Name">
        <FieldRow cols={4}>
          <TextField name="firstName" label="First name" required defaultValue={person?.firstName} />
          <TextField name="middleName" label="Middle name" defaultValue={person?.middleName} />
          <TextField name="lastName" label="Last name" required defaultValue={person?.lastName} />
          <TextField name="suffix" label="Suffix" defaultValue={person?.suffix} placeholder="Jr., Sr., III" />
        </FieldRow>
        <FieldRow>
          <TextField name="nickname" label="Nickname" defaultValue={person?.nickname} />
          <TextField name="slug" label="URL slug" defaultValue={person?.slug} hint="Blank = generated from the name." />
        </FieldRow>
        <CheckboxGroup name="roles" label="Roles" options={enumOptions(ENUMS.personRole)} defaultValues={person?.roles ?? ["DRIVER"]} />
      </Fieldset>
      <Fieldset legend="Life">
        <FieldRow>
          <PartialDateField name="birth" label="Born" defaultValue={partialDateInput(person?.birthDate, person?.birthDatePrecision)} />
          <TextField name="birthPlace" label="Birthplace" defaultValue={person?.birthPlace} />
        </FieldRow>
        <FieldRow>
          <PartialDateField name="death" label="Died" defaultValue={partialDateInput(person?.deathDate, person?.deathDatePrecision)} hint="Leave blank if living or unknown." />
          <TextField name="deathPlace" label="Place of death" defaultValue={person?.deathPlace} />
        </FieldRow>
        <FieldRow>
          <TextField name="hometown" label="Hometown" defaultValue={person?.hometown} />
          <TextField name="nationality" label="Nationality" defaultValue={person?.nationality} />
        </FieldRow>
        <FieldRow>
          <NumberField
            name="debutYear"
            label="Established premier-series debut"
            defaultValue={person?.debutYear}
            hint="Canon: the season this person's career begins. Blank = not yet decided. Used by the continuity checker."
          />
        </FieldRow>
      </Fieldset>
      <Fieldset legend="Publication">
        <Checkbox
          name="isPublic"
          label="Show on the public archive"
          hint="Untick to keep a prospect or future driver hidden until their era. People born after the universe date are always hidden."
          defaultChecked={person ? person.isPublic : true}
        />
        <Select name="canonStatus" label="Canon status (admin only)" options={enumOptions(ENUMS.canon)} defaultValue={person?.canonStatus ?? "UNREVIEWED"} />
      </Fieldset>
      <TextArea name="notes" label="Notes (admin only)" defaultValue={person?.notes} />
    </AdminForm>
  );
}
