import { PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { createRaceAction } from "../actions";
import { RaceForm } from "../RaceForm";

export const metadata = { title: "New race" };

export default async function NewRacePage({ searchParams }: { searchParams: Promise<{ season?: string }> }) {
  const { season } = await searchParams;
  const last = season ? await db.race.findFirst({ where: { seasonId: season }, orderBy: { sequence: "desc" }, select: { sequence: true } }) : null;
  return (
    <>
      <PageHeader title="New Race" back={{ href: season ? `/admin/seasons/${season}` : "/admin/races", label: season ? "Season" : "Races" }} />
      <div className="max-w-4xl">
        <RaceForm action={createRaceAction} seasonId={season} nextSequence={(last?.sequence ?? 0) + 1} />
      </div>
    </>
  );
}
