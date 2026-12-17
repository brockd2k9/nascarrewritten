import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, TextField } from "@/components/admin/fields";
import { Notice, PageHeader, SavedNotice } from "@/components/admin/ui";
import { toDateInput } from "@/lib/dates";
import { getUniverse } from "@/lib/universe";
import { saveUniverseAction } from "./actions";

export const metadata = { title: "Universe Settings" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const u = await getUniverse();
  return (
    <>
      <PageHeader title="Universe Settings" kicker="System" />
      <SavedNotice saved={saved} />
      <div className="max-w-2xl space-y-4">
        <Notice>
          The <strong>universe date</strong> is &ldquo;today&rdquo; for the public archive. The season before its year is
          treated as the latest completed season. Seasons after its year, people born after it, timeline events and dated
          articles after it are hidden from the public. Advancing this date is how the archive moves into 1993 and beyond.
        </Notice>
        <AdminForm action={saveUniverseAction} reasonField>
          <FieldRow>
            <TextField name="currentDate" label="Universe date" type="date" required defaultValue={toDateInput(u.currentDate)} />
            <TextField name="siteTitle" label="Site title" required defaultValue={u.siteTitle} />
          </FieldRow>
          <TextField name="tagline" label="Tagline" defaultValue={u.tagline} />
        </AdminForm>
      </div>
    </>
  );
}
