import Link from "next/link";
import { AdminForm } from "@/components/admin/AdminForm";
import { Checkbox, FieldRow, Fieldset, NumberField, PartialDateField, Select, TextArea, TextField } from "@/components/admin/fields";
import type { Race } from "@/generated/prisma/client";
import { enumOptions } from "@/lib/admin-actions";
import { db } from "@/lib/db";
import { fmtDuration } from "@/lib/format";
import { ENUMS } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";
import { CROWN_JEWELS } from "@/stats/crown-jewels";
import { partialDateInput } from "@/lib/validation/partial-date";

export async function RaceForm({
  action,
  race,
  seasonId,
  nextSequence,
}: {
  action: (p: ActionState, fd: FormData) => Promise<ActionState>;
  race?: Race;
  seasonId?: string;
  nextSequence?: number;
}) {
  const [seasons, tracks, points] = await Promise.all([
    db.season.findMany({ orderBy: [{ year: "desc" }, { series: { isPremier: "desc" } }], select: { id: true, year: true, isLocked: true, series: { select: { shortName: true, name: true } } } }),
    db.track.findMany({ orderBy: { name: "asc" }, include: { layouts: { orderBy: { validFrom: "asc" } } } }),
    db.pointsSystem.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (tracks.length === 0) {
    return (
      <p className="text-sm">
        Add a track first: <Link className="link" href="/admin/tracks/new">New track</Link>.
      </p>
    );
  }
  const layouts = tracks.flatMap((t) =>
    t.layouts.map((l) => ({
      value: l.id,
      label: `${t.name} — ${l.name}${l.validFrom || l.validTo ? ` (${l.validFrom ?? "?"}–${l.validTo ?? ""})` : ""}`,
    })),
  );
  return (
    <AdminForm action={action} reasonField={!!race} submitLabel={race ? "Save race" : "Create race"}>
      <Fieldset legend="Event">
        <FieldRow cols={3}>
          <Select
            name="seasonId"
            label="Season"
            required
            options={seasons.map((s) => ({ value: s.id, label: `${s.year} ${s.series.shortName ?? s.series.name}${s.isLocked ? " (locked)" : ""}` }))}
            defaultValue={race?.seasonId ?? seasonId}
          />
          <NumberField name="sequence" label="Order in season" required defaultValue={race?.sequence ?? nextSequence} hint="Chronological position, including non-points events." />
          <NumberField name="round" label="Championship round" defaultValue={race?.round} hint="Blank for non-points events." />
        </FieldRow>
        <FieldRow>
          <TextField name="name" label="Race name" required defaultValue={race?.name} />
          <TextField name="slug" label="URL slug" defaultValue={race?.slug} hint="Blank = generated from the name; unique within the season." />
        </FieldRow>
        <FieldRow cols={3}>
          <PartialDateField name="when" label="Date" defaultValue={partialDateInput(race?.date, race?.datePrecision)} />
          <Select name="type" label="Type" options={enumOptions(ENUMS.raceType)} defaultValue={race?.type ?? "POINTS"} />
          <Select name="status" label="Status" options={enumOptions(ENUMS.raceStatus)} defaultValue={race?.status ?? "SCHEDULED"} />
        </FieldRow>
        <div className="flex flex-wrap gap-6">
          <Checkbox name="countsForPoints" label="Counts for championship points" defaultChecked={race ? race.countsForPoints : true} />
          <Checkbox name="countsForWins" label="Counts as an official win" defaultChecked={race ? race.countsForWins : true} />
          <Checkbox name="countsForStats" label="Counts toward career and season statistics" defaultChecked={race ? race.countsForStats : true} hint="Untick for exhibitions and other events kept on record but outside the statistics." />
        </div>
        <Select
          name="crownJewel"
          label="Crown jewel"
          options={[...CROWN_JEWELS.map((j) => ({ value: j.key, label: j.name })), { value: "NONE", label: "Not a crown jewel" }]}
          placeholder="— Automatic (by name and track) —"
          defaultValue={race?.crownJewel}
          hint="Set it only if the race was renamed or moved, or should not count."
        />
        <Select name="pointsSystemOverrideId" label="Points system override" options={points.map((p) => ({ value: p.id, label: p.name }))} placeholder="— Use the season's points system —" defaultValue={race?.pointsSystemOverrideId} />
      </Fieldset>
      <Fieldset legend="Venue">
        <FieldRow>
          <Select name="trackId" label="Track" required options={tracks.map((t) => ({ value: t.id, label: t.name }))} placeholder="— Choose —" defaultValue={race?.trackId} />
          <Select name="layoutId" label="Layout" options={layouts} placeholder="— Unknown —" defaultValue={race?.layoutId} hint="Must belong to the chosen track." />
        </FieldRow>
      </Fieldset>
      <Fieldset legend="Distance">
        <FieldRow cols={4}>
          <NumberField name="scheduledLaps" label="Scheduled laps" defaultValue={race?.scheduledLaps} />
          <NumberField name="scheduledDistanceMiles" label="Scheduled miles" decimal defaultValue={race?.scheduledDistanceMiles?.toString()} />
          <NumberField name="actualLaps" label="Laps run" defaultValue={race?.actualLaps} />
          <NumberField name="actualDistanceMiles" label="Miles run" decimal defaultValue={race?.actualDistanceMiles?.toString()} />
        </FieldRow>
      </Fieldset>
      <Fieldset legend="Race facts (blank = unknown)">
        <p className="text-xs text-ink-3">Weather, cautions, red flags, leaders, margin, pole and fastest lap are entered on the race&apos;s Race-day page.</p>
        <FieldRow cols={4}>
          <NumberField name="averageSpeedMph" label="Average speed (mph)" decimal defaultValue={race?.averageSpeedMph?.toString()} />
          <TextField name="duration" label="Time of race" defaultValue={fmtDuration(race?.durationSeconds) ?? ""} placeholder="H:MM:SS" />
          <NumberField name="attendance" label="Attendance" defaultValue={race?.attendance} />
        </FieldRow>
        <NumberField name="totalPurse" label="Total purse ($)" decimal defaultValue={race?.totalPurse?.toString()} />
      </Fieldset>
      <Fieldset legend="Admin">
        <Select name="canonStatus" label="Canon status (admin only)" options={enumOptions(ENUMS.canon)} defaultValue={race?.canonStatus ?? "UNREVIEWED"} />
        <TextArea name="notes" label="Notes (admin only)" defaultValue={race?.notes} />
      </Fieldset>
    </AdminForm>
  );
}
