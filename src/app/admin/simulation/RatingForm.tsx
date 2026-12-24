import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, Select, TextArea } from "@/components/admin/fields";
import type { AttributeDef } from "@/simulation/attributes";
import type { ActionState } from "@/lib/validation/form";

export interface RatingDefaults {
  attribute?: string;
  value?: number;
  seasonFrom?: number;
  seasonTo?: number | null;
  basis?: string;
  explanation?: string | null;
  researchId?: string | null;
}

/** Add or edit one season-specific rating. */
export function RatingForm({
  action,
  attributes,
  research,
  defaults,
  editing,
  series = [],
}: {
  action: (p: ActionState, fd: FormData) => Promise<ActionState>;
  attributes: readonly AttributeDef[];
  research: { id: string; title: string }[];
  defaults?: RatingDefaults;
  editing?: boolean;
  /** Offered when adding a rating; a saved rating keeps its series. */
  series?: { id: string; name: string }[];
}) {
  return (
    <AdminForm action={action} submitLabel={editing ? "Save rating" : "Add rating"} compact reasonField={editing}>
      <FieldRow cols={4}>
        {editing ? (
          <input type="hidden" name="attribute" value={defaults?.attribute ?? ""} />
        ) : (
          <Select name="attribute" label="Attribute" required options={attributes.map((a) => ({ value: a.key, label: `${a.group}: ${a.label}${a.used ? "" : " (recorded only)"}` }))} defaultValue={defaults?.attribute} />
        )}
        <NumberField name="value" label="Rating (1–100)" required defaultValue={defaults?.value} />
        <NumberField name="seasonFrom" label="From season" required defaultValue={defaults?.seasonFrom} />
        <NumberField name="seasonTo" label="Through season" defaultValue={defaults?.seasonTo} hint="Blank = until the next rating." />
      </FieldRow>
      {!editing && series.length > 1 && (
        <Select name="seriesId" label="Counts in" placeholder="Every series" options={series.map((s) => ({ value: s.id, label: s.name }))} hint="A series' own rating is used there instead of the rating for every series." />
      )}
      <FieldRow>
        <Select
          name="basis"
          label="Basis"
          options={[{ value: "ESTIMATED", label: "Estimated" }, { value: "DOCUMENTED", label: "Documented (cite research)" }, { value: "ALTERNATE_HISTORY", label: "Alternate history" }]}
          defaultValue={defaults?.basis ?? "ESTIMATED"}
        />
        <Select name="researchId" label="Research reference" placeholder="—" options={research.map((r) => ({ value: r.id, label: r.title }))} defaultValue={defaults?.researchId} hint="Required for a documented value." />
      </FieldRow>
      <TextArea name="explanation" label="Explanation (required for estimates and alternate history)" rows={2} defaultValue={defaults?.explanation} hint="Why this value, from what was known by that season. Accomplishments after the universe date may not be used." />
    </AdminForm>
  );
}
