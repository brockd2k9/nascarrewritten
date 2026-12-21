import { FieldRow, Fieldset, Hidden, NumberField, Select, TextArea, TextField } from "@/components/admin/fields";

/** Fields shared by the race and season simulators. */

export function SeedAndKey({ submissionKey }: { submissionKey: string }) {
  return (
    <>
      <Hidden name="submissionKey" value={submissionKey} />
      <TextField name="seed" label="Seed" placeholder="Blank = generate one" hint="The same seed, model version and inputs always give the same result. Letters, digits, - and _." />
    </>
  );
}

export function PointsAndField({ pointsSystems, allowLimit }: { pointsSystems: { id: string; name: string }[]; allowLimit?: boolean }) {
  return (
    <FieldRow cols={allowLimit ? 3 : 2}>
      <Select name="pointsSystemId" label="Points system" options={pointsSystems.map((p) => ({ value: p.id, label: p.name }))} placeholder="The season's own (or its approved plan's)" />
      <NumberField name="maxStarters" label="Starting-field limit" hint="Blank = every entry starts. Extra entries fail to qualify." />
      {allowLimit && <NumberField name="raceLimit" label="Only the first N races" hint="Blank = the whole schedule." />}
    </FieldRow>
  );
}

export function ParticipantsField({ required }: { required?: boolean }) {
  return (
    <TextArea
      name="participants"
      label={required ? "Participants" : "Participants (optional)"}
      rows={6}
      mono
      hint={`One entry per line: driver-slug | team-slug | car number | make-slug. Everything after the driver may be blank.${required ? "" : " Blank = the archive race's own entry list (withdrawn entries left out; results are never read)."}`}
    />
  );
}

export function ConditionFields() {
  return (
    <Fieldset legend="Race conditions">
      <p className="text-xs text-ink-3">Leave a condition blank if it is not known. The engine then uses a neutral value and lists it as a simulation assumption. Documented archive weather is used where the race record has it.</p>
      <FieldRow cols={3}>
        <NumberField name="cond_temperatureF" label="Temperature (°F)" />
        <Select name="cond_precipitation" label="Rain" placeholder="Unknown" options={[{ value: "NONE", label: "None" }, { value: "LIGHT", label: "Light" }, { value: "HEAVY", label: "Heavy" }]} />
        <Select name="cond_trackCondition" label="Track condition" placeholder="Unknown" options={["DRY", "DUSTY", "DAMP", "WET"].map((v) => ({ value: v, label: v.toLowerCase() }))} />
      </FieldRow>
      <FieldRow cols={3}>
        <Select name="cond_visibility" label="Visibility" placeholder="Unknown" options={["GOOD", "REDUCED", "POOR"].map((v) => ({ value: v, label: v.toLowerCase() }))} />
        <Select name="cond_wind" label="Wind" placeholder="Unknown" options={["CALM", "BREEZY", "WINDY"].map((v) => ({ value: v, label: v.toLowerCase() }))} />
      </FieldRow>
      <NumberField
        name="referenceSpeedMph"
        label="Reference pole speed (mph)"
        decimal
        hint="For time trials: the fastest simulated car runs this speed and the others are slower by their simulated gap. Blank = the fastest qualifying speed the archive records for this race, else for the latest earlier race at the same track; if there is none, no speeds are shown."
      />
    </Fieldset>
  );
}
