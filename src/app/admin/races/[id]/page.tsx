import { ResearchPanel } from "@/components/admin/ResearchPanel";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { RaceTabs, ResultsStatePill } from "@/components/admin/RaceTabs";
import { Card, Notice, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { deleteRaceAction, updateRaceAction } from "../actions";
import { RaceForm } from "../RaceForm";
import { racePath, seasonLabel, SERIES_REF } from "@/lib/series";

export default async function EditRacePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const race = await db.race.findUnique({ where: { id }, include: { season: { include: { series: SERIES_REF } }, _count: { select: { entries: true } } } });
  if (!race) notFound();
  const recap = await db.contentDocument.findFirst({ where: { kind: "RACE_RECAP", raceId: id }, select: { id: true, publishedRevisionId: true } });
  return (
    <>
      <PageHeader
        title={race.name}
        kicker={`${race.season.year} · ${race.round ? `Round ${race.round}` : "Non-points"}`}
        back={{ href: `/admin/seasons/${race.seasonId}`, label: seasonLabel(race.season) }}
        actions={
          <>
            <Link className="btn btn-secondary" href={racePath(race)} target="_blank">Public page ↗</Link>
            <ActionButton action={deleteRaceAction.bind(null, id, race.seasonId)} label="Delete" confirm={`Delete the ${race.season.year} ${race.name}${race._count.entries ? ` and its results (${race._count.entries} entries${race.resultsState === "PUBLISHED" ? ", published" : ""})` : ""}?\n\nRace-day details and points adjustments for this race are deleted too, and the statistics are recalculated. Written recaps are kept as unpublished documents.`} />
          </>
        }
      />
      <RaceTabs raceId={id} active="race" />
      <SavedNotice saved={saved} />
      {race.season.isLocked && (
        <div className="mb-4"><Notice tone="warn">The {race.season.year} season is locked. Changes to this race will be refused until it is unlocked.</Notice></div>
      )}
      <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
        <RaceForm action={updateRaceAction.bind(null, id)} race={race} />
        <div className="space-y-6">
          <Card title="Results">
            <p className="text-sm mb-2"><ResultsStatePill state={race.resultsState} /></p>
            <p className="text-sm"><strong className="num">{race._count.entries}</strong> entries on file.</p>
            <p className="text-sm mt-2 space-x-3">
              <Link className="link" href={`/admin/races/${id}/results`}>Open the results grid</Link>
              <Link className="link" href={`/admin/races/${id}/race-day`}>Race-day details</Link>
            </p>
          </Card>
          <Card title="Race Recap">
            {recap ? (
              <p className="text-sm">
                {recap.publishedRevisionId ? <Pill tone="ok">published</Pill> : <Pill>draft</Pill>}{" "}
                <Link className="link" href={`/admin/content/${recap.id}`}>Open in editor</Link>
              </p>
            ) : (
              <Link className="link text-sm" href={`/admin/content/new?kind=RACE_RECAP&target=${id}`}>Write a recap</Link>
            )}
          </Card>
        </div>
      </div>
      <div className="mt-6 max-w-3xl">
        <ResearchPanel field="raceId" id={id} />
      </div>
    </>
  );
}
