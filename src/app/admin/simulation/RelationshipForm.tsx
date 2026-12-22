import { AdminForm } from "@/components/admin/AdminForm";
import { Checkbox, FieldRow, NumberField, Select, TextArea, TextField } from "@/components/admin/fields";
import type { DriverRelationship } from "@/generated/prisma/client";
import type { ActionState } from "@/lib/validation/form";
import { RELATIONSHIP_LABEL } from "@/simulation/relationships";

export function RelationshipForm({
  action,
  rel,
  people,
  storylines,
  defaults,
}: {
  action: (p: ActionState, fd: FormData) => Promise<ActionState>;
  rel?: DriverRelationship;
  people: { id: string; label: string }[];
  storylines: { id: string; title: string; startYear: number }[];
  defaults?: { driverAId?: string; driverBId?: string; storylineId?: string; type?: string; startYear?: number };
}) {
  const opts = people.map((p) => ({ value: p.id, label: p.label }));
  return (
    <AdminForm action={action} submitLabel={rel ? "Save relationship" : "Propose relationship"} reasonField={rel?.decision === "APPROVED"}>
      <FieldRow>
        <Select name="driverAId" label="Driver A" required placeholder="—" options={opts} defaultValue={rel?.driverAId ?? defaults?.driverAId} />
        <Select name="driverBId" label="Driver B" required placeholder="—" options={opts} defaultValue={rel?.driverBId ?? defaults?.driverBId} />
      </FieldRow>
      <FieldRow cols={3}>
        <Select name="type" label="Type" options={Object.entries(RELATIONSHIP_LABEL).map(([value, label]) => ({ value, label }))} defaultValue={rel?.type ?? defaults?.type ?? "COMPETITIVE_TENSION"} />
        <TextField name="customType" label="Name (for Other)" defaultValue={rel?.customType} />
        <Select
          name="basis"
          label="Basis"
          options={[{ value: "RESEARCHED", label: "Researched (attach sources)" }, { value: "ALTERNATE_HISTORY", label: "Alternate-history development" }]}
          defaultValue={rel?.basis ?? "RESEARCHED"}
        />
      </FieldRow>
      <Checkbox name="mutual" label="Mutual" hint="Unticked: one-sided, from driver A toward driver B." defaultChecked={rel ? rel.mutual : true} />
      <FieldRow cols={3}>
        <NumberField name="intensity" label="Intensity (1–100)" defaultValue={rel?.intensity} hint="Blank = unknown." />
        <NumberField name="respect" label="Respect (1–100)" defaultValue={rel?.respect} hint="Blank = unknown." />
        <NumberField name="tension" label="Tension (1–100)" defaultValue={rel?.tension} hint="Blank = unknown." />
      </FieldRow>
      <FieldRow cols={3}>
        <NumberField name="startYear" label="Begins (season)" required defaultValue={rel?.startYear ?? defaults?.startYear} />
        <NumberField name="endYear" label="Ends (season)" defaultValue={rel?.endYear} hint="Blank while it continues." />
        <Select name="storylineId" label="Storyline" placeholder="—" options={storylines.map((s) => ({ value: s.id, label: `${s.startYear} ${s.title}` }))} defaultValue={rel?.storylineId ?? defaults?.storylineId} />
      </FieldRow>
      <TextArea name="notes" label="Notes" rows={3} defaultValue={rel?.notes} hint="Record only what the sources support. Do not invent conversations, feelings or motives." />
    </AdminForm>
  );
}
