import { Checkbox, FieldRow, Select, TextArea, TextField } from "@/components/admin/fields";
import { humanize } from "@/lib/format";

const CATS = ["CHAMPIONSHIP", "MAJOR_VICTORY", "DRIVER_DEBUT", "RETIREMENT", "TEAM_FORMATION", "TEAM_DEVELOPMENT", "TRACK_DEVELOPMENT", "MANUFACTURER", "RULE_CHANGE", "RIVALRY", "HISTORICAL_DEVELOPMENT", "OTHER"];

export interface TimelineDefaults {
  year?: number;
  date?: string;
  category?: string;
  title?: string;
  description?: string | null;
  importance?: number;
  isPublic?: boolean;
  person?: string;
  person2?: string;
  links?: string;
}

export function TimelineFields({ e = {} }: { e?: TimelineDefaults }) {
  return (
    <>
      <FieldRow cols={3}>
        <TextField name="year" label="Year" required defaultValue={e.year} inputMode="numeric" />
        <TextField name="date" label="Date" type="date" defaultValue={e.date} hint="Only if known to the day" />
        <Select name="category" label="Category" defaultValue={e.category ?? "HISTORICAL_DEVELOPMENT"} options={CATS.map((c) => ({ value: c, label: humanize(c) }))} />
      </FieldRow>
      <TextField name="title" label="Headline" required defaultValue={e.title} hint="Written as in-universe fact." />
      <TextArea name="description" label="Description" rows={3} defaultValue={e.description} />
      <FieldRow cols={3}>
        <Select
          name="importance"
          label="Importance"
          defaultValue={String(e.importance ?? 2)}
          options={[{ value: "1", label: "1 — landmark" }, { value: "2", label: "2 — notable" }, { value: "3", label: "3 — detail" }]}
        />
        <TextField name="person" label="Driver / person" defaultValue={e.person} placeholder="driver:slug" />
        <TextField name="person2" label="Second person" defaultValue={e.person2} placeholder="driver:slug (rivalries)" />
      </FieldRow>
      <TextField name="links" label="Other records" defaultValue={e.links} placeholder="team:slug, track:slug, race:1987/slug, season:1987, document:slug" hint="Comma-separated; at most one of each kind." />
      <Checkbox name="isPublic" label="Show on the public timeline" defaultChecked={e.isPublic ?? true} />
    </>
  );
}
