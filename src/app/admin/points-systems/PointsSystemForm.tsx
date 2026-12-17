import { AdminForm } from "@/components/admin/AdminForm";
import { Checkbox, CheckboxGroup, FieldRow, Fieldset, NumberField, TextArea, TextField } from "@/components/admin/fields";
import type { PointsSystem } from "@/generated/prisma/client";
import type { ActionState } from "@/lib/validation/form";
import { positionTableRulesSchema, TIEBREAKER_LABELS, TIEBREAKERS } from "@/lib/validation/points";

export function PointsSystemForm({ action, system }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; system?: PointsSystem }) {
  const parsed = system ? positionTableRulesSchema.safeParse(system.rules) : null;
  const rules = parsed?.success ? parsed.data : null;
  return (
    <AdminForm action={action} reasonField={!!system} submitLabel={system ? "Save points system" : "Create points system"}>
      <FieldRow>
        <TextField name="name" label="Name" required defaultValue={system?.name} placeholder="e.g. 1975 position table" />
        <TextField name="slug" label="URL slug" defaultValue={system?.slug} hint="Blank = generated from the name." />
      </FieldRow>
      <TextArea name="description" label="Description" defaultValue={system?.description} rows={2} />
      <Fieldset legend="Position table">
        <TextArea
          name="positions"
          label="Points by finishing position"
          required
          mono
          rows={3}
          defaultValue={rules?.positions.join(", ")}
          hint="Points for 1st, 2nd, 3rd… separated by commas or spaces."
        />
        <NumberField name="beyondTable" label="Points beyond the table" defaultValue={rules?.beyondTable ?? 0} hint="Awarded to classified finishers past the last listed position." />
      </Fieldset>
      <Fieldset legend="Bonuses">
        <FieldRow>
          <NumberField name="ledLapBonus" label="Led at least one lap" defaultValue={rules?.ledLapBonus ?? 0} />
          <NumberField name="mostLapsLedBonus" label="Led the most laps" defaultValue={rules?.mostLapsLedBonus ?? 0} />
        </FieldRow>
        <p className="text-xs text-ink-3">If laps-led data for a race is incomplete, the engine will flag the bonus as unverifiable rather than guess.</p>
      </Fieldset>
      <Fieldset legend="Rulings">
        <Checkbox name="disqualifiedEarnPoints" label="Disqualified entries keep points for their classified position" defaultChecked={rules?.disqualifiedEarnPoints} />
        <CheckboxGroup
          name="tiebreakers"
          label="Tiebreakers (applied in the listed order)"
          options={TIEBREAKERS.map((t) => ({ value: t, label: TIEBREAKER_LABELS[t] }))}
          defaultValues={rules?.tiebreakers ?? ["MOST_WINS", "BEST_FINISH_COUNTBACK"]}
        />
      </Fieldset>
    </AdminForm>
  );
}
