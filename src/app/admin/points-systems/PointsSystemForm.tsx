import { AdminForm } from "@/components/admin/AdminForm";
import { Checkbox, CheckboxGroup, FieldRow, Fieldset, NumberField, Select, TextArea, TextField } from "@/components/admin/fields";
import type { PointsSystem } from "@/generated/prisma/client";
import type { ActionState } from "@/lib/validation/form";
import { formatDistanceBands, TIEBREAKER_LABELS, TIEBREAKERS } from "@/lib/validation/points";
import { normalizeRules, type RuleComponent } from "@/stats/rules";

export function PointsSystemForm({ action, system }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; system?: PointsSystem }) {
  let rules = null;
  try {
    rules = system ? normalizeRules(system.kind, system.rules) : null;
  } catch {
    rules = null;
  }
  const c = <T extends RuleComponent["type"]>(t: T) => rules?.components.find((x) => x.type === t) as Extract<RuleComponent, { type: T }> | undefined;
  const pos = c("POSITION_TABLE");
  const bands = c("DISTANCE_BANDS");
  const bonus = (t: "START_BONUS" | "WIN_BONUS" | "LED_LAP_BONUS" | "MOST_LAPS_LED_BONUS" | "POLE_BONUS") => c(t)?.points ?? 0;
  return (
    <AdminForm action={action} reasonField={!!system} submitLabel={system ? "Save points system" : "Create points system"}>
      <FieldRow>
        <TextField name="name" label="Name" required defaultValue={system?.name} placeholder="e.g. 1975 position table" />
        <TextField name="slug" label="URL slug" defaultValue={system?.slug} hint="Blank = generated from the name." />
      </FieldRow>
      <TextArea name="description" label="Description" defaultValue={system?.description} rows={2} />
      <p className="text-xs text-ink-3">
        A points system is built from the rules below; every rule you fill in is added together for each started car. Leave a rule
        blank or 0 to leave it out. Nothing is assumed — historical systems often had no bonuses at all.
      </p>
      <Fieldset legend="By finishing position">
        <TextArea name="positions" label="Points by finishing position" mono rows={3} defaultValue={pos?.positions.join(", ")} hint="Points for 1st, 2nd, 3rd… separated by commas or spaces." />
        <NumberField name="beyondTable" label="Points beyond the table" defaultValue={pos?.beyondTable ?? 0} hint="For classified finishers past the last listed position." />
      </Fieldset>
      <Fieldset legend="By race distance">
        <Select
          name="distanceBasis"
          label="Distance used"
          options={[
            { value: "SCHEDULED", label: "Scheduled distance" },
            { value: "ACTUAL", label: "Distance actually run" },
          ]}
          defaultValue={bands?.basis ?? "SCHEDULED"}
        />
        <TextArea
          name="distanceBands"
          label="Position tables by distance (miles)"
          mono
          rows={4}
          defaultValue={bands ? formatDistanceBands(bands.bands) : ""}
          hint={'One band per line: "0-249.99: 100, 90, 80 / 5" (min–max miles: points by position / points beyond). Open-ended: "250+: 200, 190".'}
        />
      </Fieldset>
      <Fieldset legend="By laps completed">
        <NumberField name="perLap" label="Points per lap completed" decimal defaultValue={c("LAPS_COMPLETED")?.perLap ?? ""} hint="e.g. 0.25. Blank = not used." />
      </Fieldset>
      <Fieldset legend="Bonuses">
        <FieldRow cols={3}>
          <NumberField name="startBonus" label="Starting the race" defaultValue={bonus("START_BONUS")} />
          <NumberField name="winBonus" label="Winning" defaultValue={bonus("WIN_BONUS")} />
          <NumberField name="poleBonus" label="Winning the pole" defaultValue={bonus("POLE_BONUS")} />
          <NumberField name="ledLapBonus" label="Leading at least one lap" defaultValue={bonus("LED_LAP_BONUS")} />
          <NumberField name="mostLapsLedBonus" label="Leading the most laps" defaultValue={bonus("MOST_LAPS_LED_BONUS")} />
        </FieldRow>
        <TextArea name="qualifyingPositions" label="Points by qualifying position" mono rows={2} defaultValue={c("QUALIFYING_TABLE")?.positions.join(", ")} hint="Points for qualifying 1st, 2nd… Blank = not used." />
        <p className="text-xs text-ink-3">When the data a bonus needs is unknown (e.g. incomplete laps led), the engine marks that car&apos;s points as unknown instead of guessing.</p>
      </Fieldset>
      <Fieldset legend="Rulings">
        <Checkbox name="disqualifiedEarnPoints" label="Disqualified entries keep points for their classified position" defaultChecked={rules?.disqualifiedEarnPoints} />
        <Select
          name="rounding"
          label="Rounding of each car's total"
          options={[
            { value: "NONE", label: "None (keep fractions)" },
            { value: "ROUND", label: "Round to nearest point" },
            { value: "FLOOR", label: "Round down" },
          ]}
          defaultValue={rules?.rounding ?? "NONE"}
        />
        <Select
          name="zeroFloor"
          label="Championship points below zero"
          options={[
            { value: "NONE", label: "Allowed (no floor)" },
            { value: "RUNNING", label: "Never below zero — a penalty stops at zero" },
            { value: "FINAL", label: "Shown as zero — penalties still count against later points" },
          ]}
          defaultValue={rules?.zeroFloor ?? "NONE"}
        />
        <CheckboxGroup
          name="tiebreakers"
          label="Championship tiebreakers (applied in the listed order)"
          options={TIEBREAKERS.map((t) => ({ value: t, label: TIEBREAKER_LABELS[t] }))}
          defaultValues={rules?.tiebreakers ?? ["MOST_WINS", "BEST_FINISH_COUNTBACK"]}
        />
      </Fieldset>
    </AdminForm>
  );
}
