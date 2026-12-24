import { AdminForm } from "@/components/admin/AdminForm";
import { CONFIDENCE_LABEL } from "@/components/admin/canon";
import { FieldRow, Fieldset, NumberField, PartialDateField, Select, TextArea, TextField } from "@/components/admin/fields";
import type { ResearchReference } from "@/generated/prisma/client";
import { personOptions, teamOptions, manufacturerOptions } from "@/lib/admin-options";
import { db } from "@/lib/db";
import { CANON_ENUMS } from "@/lib/validation/canon";
import type { ActionState } from "@/lib/validation/form";
import { partialDateInput } from "@/lib/validation/partial-date";
import { raceLabel, SEASON_REF } from "@/lib/series";

export type ResearchDefaults = Partial<Pick<ResearchReference, "seasonYear" | "raceId" | "personId" | "teamId" | "manufacturerId" | "trackId" | "divergenceNoteId" | "driverRelationshipId">>;

export async function ResearchForm({
  action,
  row,
  defaults,
}: {
  action: (p: ActionState, fd: FormData) => Promise<ActionState>;
  row?: ResearchReference;
  defaults?: ResearchDefaults;
}) {
  const v = { ...defaults, ...row };
  const [people, teams, makes, tracks, notes, races] = await Promise.all([
    personOptions(),
    teamOptions(),
    manufacturerOptions(),
    db.track.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.divergenceNote.findMany({ select: { id: true, title: true }, orderBy: { title: "asc" } }),
    db.race.findMany({
      where: v.seasonYear ? { season: { year: v.seasonYear } } : v.raceId ? { id: v.raceId } : { id: "-" },
      select: { id: true, name: true, season: SEASON_REF },
      orderBy: [{ season: { year: "asc" } }, { sequence: "asc" }],
    }),
  ]);
  const opt = (xs: { id: string; label: string }[]) => xs.map((x) => ({ value: x.id, label: x.label }));
  return (
    <AdminForm action={action} reasonField={!!row} submitLabel={row ? "Save reference" : "Add reference"}>
      <Fieldset legend="Reference">
        <FieldRow cols={3}>
          <Select
            name="kind"
            label="Kind"
            options={[
              { value: "SOURCE", label: "Source (publication, record, interview)" },
              { value: "NOTE", label: "Research note (working material)" },
            ]}
            defaultValue={v.kind ?? "SOURCE"}
          />
          <TextField name="title" label="Title" required defaultValue={v.title} className="md:col-span-2" />
        </FieldRow>
        <FieldRow cols={3}>
          <TextField name="publisher" label="Publisher / organization" defaultValue={v.publisher} />
          <TextField name="author" label="Author" defaultValue={v.author} />
          <PartialDateField name="published" label="Publication date" defaultValue={partialDateInput(v.publishedDate, v.publishedPrecision)} />
        </FieldRow>
        <TextField name="url" label="URL" defaultValue={v.url} hint="Only an address you have actually consulted." />
        <TextArea name="supports" label="What it supports" defaultValue={v.supports} rows={4} />
        <Select
          name="confidence"
          label="Confidence"
          options={CANON_ENUMS.confidence.map((c) => ({ value: c, label: CONFIDENCE_LABEL[c] ?? c }))}
          defaultValue={v.confidence ?? "UNVERIFIED"}
        />
        <p className="text-xs text-ink-3">
          Verified: confirmed by independent sources. Single source: one source only. Conflicting: sources disagree. Unverified: not yet checked. Deliberate
          alternate history: this universe departs from the source on purpose (link the decision). A reference is never canon by itself.
        </p>
      </Fieldset>
      <Fieldset legend="Relevant to">
        <FieldRow cols={3}>
          <NumberField name="seasonYear" label="Season" defaultValue={v.seasonYear} />
          <Select name="raceId" label="Race" options={races.map((r) => ({ value: r.id, label: raceLabel(r) }))} placeholder="—" defaultValue={v.raceId} />
          <Select name="personId" label="Driver / person" options={opt(people)} placeholder="—" defaultValue={v.personId} />
        </FieldRow>
        <FieldRow cols={3}>
          <Select name="teamId" label="Team" options={opt(teams)} placeholder="—" defaultValue={v.teamId} />
          <Select name="manufacturerId" label="Manufacturer" options={opt(makes)} placeholder="—" defaultValue={v.manufacturerId} />
          <Select name="trackId" label="Track" options={tracks.map((t) => ({ value: t.id, label: t.name }))} placeholder="—" defaultValue={v.trackId} />
        </FieldRow>
        <Select name="divergenceNoteId" label="Alternate-history decision" options={notes.map((n) => ({ value: n.id, label: n.title }))} placeholder="—" defaultValue={v.divergenceNoteId} />
        {v.driverRelationshipId && (
          <p className="text-sm">
            <input type="hidden" name="driverRelationshipId" value={v.driverRelationshipId} />
            Supports a <a className="link" href={`/admin/simulation/relationships/${v.driverRelationshipId}`}>driver relationship</a> (Simulation Center).
          </p>
        )}
        <p className="text-xs text-ink-3">Races are listed for the chosen season; save with a season first to pick a race.</p>
      </Fieldset>
    </AdminForm>
  );
}
