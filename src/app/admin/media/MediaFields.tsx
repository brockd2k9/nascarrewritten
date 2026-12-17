import { Checkbox, FieldRow, Select, TextArea, TextField } from "@/components/admin/fields";
import { humanize } from "@/lib/format";

export const MEDIA_KINDS = ["DRIVER_PORTRAIT", "RACE_PHOTO", "VICTORY_LANE", "TRACK_PHOTO", "TEAM_PHOTO", "ADVERTISEMENT", "EDITORIAL", "DOCUMENT", "OTHER"];

type M = {
  title?: string;
  slug?: string;
  kind?: string;
  caption?: string | null;
  description?: string | null;
  year?: number | null;
  date?: string | null;
  photographer?: string | null;
  source?: string | null;
  rights?: string | null;
  notes?: string | null;
  isPublic?: boolean;
  featured?: boolean;
};

/** Metadata fields shared by upload and edit. Credits are never filled in for you. */
export function MediaFields({ m = {} }: { m?: M }) {
  return (
    <>
      <FieldRow>
        <TextField name="title" label="Title" required defaultValue={m.title} />
        <Select name="kind" label="Type" defaultValue={m.kind ?? "RACE_PHOTO"} options={MEDIA_KINDS.map((k) => ({ value: k, label: humanize(k) }))} />
      </FieldRow>
      <TextArea name="caption" label="Caption" rows={2} defaultValue={m.caption} hint="As printed beneath the photo. Describe only what the record supports." />
      <TextArea name="description" label="Description" rows={2} defaultValue={m.description} />
      <FieldRow cols={3}>
        <TextField name="year" label="Year" defaultValue={m.year} inputMode="numeric" />
        <TextField name="date" label="Date" type="date" defaultValue={m.date} />
        <TextField name="slug" label="Slug" defaultValue={m.slug} hint="Used in {{photo media:slug}}" />
      </FieldRow>
      <fieldset className="border border-rule p-3">
        <legend className="display text-xs font-semibold tracking-wider px-1">Credit &amp; ownership</legend>
        <p className="text-xs text-ink-3 mb-2">Enter credits only from the image&apos;s own documentation. Leave blank when unknown — the site then prints “Photographer unknown”.</p>
        <FieldRow cols={3}>
          <TextField name="photographer" label="Photographer" defaultValue={m.photographer} />
          <TextField name="source" label="Source / collection" defaultValue={m.source} />
          <TextField name="rights" label="Copyright / rights" defaultValue={m.rights} />
        </FieldRow>
      </fieldset>
      <TextArea name="notes" label="Admin notes" rows={2} defaultValue={m.notes} hint="Never shown publicly." />
      <FieldRow>
        <Checkbox name="isPublic" label="Public" defaultChecked={m.isPublic ?? true} hint="Private images are visible only to admins." />
        <Checkbox name="featured" label="Photo feature" defaultChecked={m.featured ?? false} hint="Offered for the front page." />
      </FieldRow>
    </>
  );
}
