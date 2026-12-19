import { PageHeader } from "@/components/admin/ui";
import { createStorylineAction } from "../actions";
import { StorylineForm } from "../StorylineForm";

export const metadata = { title: "New Storyline" };

export default async function NewStorylinePage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const { year } = await searchParams;
  return (
    <>
      <PageHeader title="New Storyline" kicker="Storylines & rivalries · admin only" back={{ href: "/admin/storylines", label: "Storylines" }} />
      <div className="max-w-3xl"><StorylineForm action={createStorylineAction} defaults={{ startYear: year && /^\d{4}$/.test(year) ? Number(year) : undefined }} /></div>
    </>
  );
}
