import { PageHeader } from "@/components/admin/ui";
import { createResearchAction } from "../actions";
import { ResearchForm, type ResearchDefaults } from "../ResearchForm";

export const metadata = { title: "New Research Reference" };

const IDS = ["raceId", "personId", "teamId", "manufacturerId", "trackId", "divergenceNoteId", "driverRelationshipId"] as const;

export default async function NewResearchPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const defaults: ResearchDefaults = {};
  if (sp.seasonYear && /^\d{4}$/.test(sp.seasonYear)) defaults.seasonYear = Number(sp.seasonYear);
  for (const k of IDS) if (sp[k]) defaults[k] = sp[k];
  return (
    <>
      <PageHeader title="New Research Reference" kicker="Research · admin only" back={{ href: "/admin/research", label: "Research" }} />
      <div className="max-w-4xl"><ResearchForm action={createResearchAction} defaults={defaults} /></div>
    </>
  );
}
