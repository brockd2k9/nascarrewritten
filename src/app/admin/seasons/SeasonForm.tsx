import { AdminForm } from "@/components/admin/AdminForm";
import { Checkbox, FieldRow, Fieldset, NumberField, Select, TextArea, TextField } from "@/components/admin/fields";
import type { Season } from "@/generated/prisma/client";
import { enumOptions } from "@/lib/admin-actions";
import { db } from "@/lib/db";
import { ENUMS } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";

export async function SeasonForm({ action, season }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; season?: Season }) {
  const [series, points] = await Promise.all([
    db.series.findMany({ orderBy: [{ isPremier: "desc" }, { sortOrder: "asc" }] }),
    db.pointsSystem.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const premier = series.find((s) => s.isPremier);
  const pointsOptions = points.map((p) => ({ value: p.id, label: p.name }));
  return (
    <AdminForm action={action} reasonField={!!season} submitLabel={season ? "Save season" : "Create season"}>
      <FieldRow cols={3}>
        <Select name="seriesId" label="Series" required options={series.map((s) => ({ value: s.id, label: s.name }))} defaultValue={season?.seriesId ?? premier?.id} />
        <NumberField name="year" label="Year" required defaultValue={season?.year} placeholder="e.g. 1950" />
        <Select name="status" label="Status" options={enumOptions(ENUMS.seasonStatus)} defaultValue={season?.status ?? "PLANNED"} />
      </FieldRow>
      <Fieldset legend="Championship">
        <FieldRow>
          <Select name="driverPointsSystemId" label="Drivers' points system" options={pointsOptions} placeholder="— Not set —" defaultValue={season?.driverPointsSystemId} />
          <Select name="ownerPointsSystemId" label="Owners' points system" options={pointsOptions} placeholder="— Not set —" defaultValue={season?.ownerPointsSystemId} />
        </FieldRow>
        <NumberField name="scheduledRaceCount" label="Scheduled points races" defaultValue={season?.scheduledRaceCount} hint="As officially scheduled, if known. Independent of how many races are entered." />
      </Fieldset>
      <Fieldset legend="Continuity">
        <Checkbox name="isLocked" label="Lock this season" hint="A locked season's races and results cannot be changed until it is unlocked with a documented reason." defaultChecked={season?.isLocked} />
        <TextField name="lockReason" label="Lock reason" defaultValue={season?.lockReason} />
        <Select name="canonStatus" label="Canon status (admin only)" options={enumOptions(ENUMS.canon)} defaultValue={season?.canonStatus ?? "UNREVIEWED"} />
      </Fieldset>
      <TextArea name="notes" label="Notes (admin only)" defaultValue={season?.notes} />
    </AdminForm>
  );
}
