import { randomUUID } from "node:crypto";
import { AdminForm } from "@/components/admin/AdminForm";
import { Hidden, Select } from "@/components/admin/fields";
import { Planned, SimulatedBanner } from "@/components/admin/simulation";
import { Notice, PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { seriesNameIn } from "@/lib/queries/public";
import { getUniverse } from "@/lib/universe";
import { startSimulationAction } from "../actions";
import { ParticipantsField, PointsAndField, SeedAndKey } from "../RunFields";
import { RepeatedNumbersNotice, racesWithRepeatedNumbers } from "../repeated";

export const metadata = { title: "Season Simulator" };

export default async function SeasonSimulatorPage() {
  const u = await getUniverse();
  const [seasons, pointsSystems] = await Promise.all([
    db.season.findMany({
      where: { year: { lte: u.currentYear } },
      orderBy: { year: "desc" },
      select: { id: true, year: true, isLocked: true, series: { select: { name: true, names: { orderBy: { startYear: "asc" } } } }, _count: { select: { races: true } } },
    }),
    db.pointsSystem.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const repeated = await racesWithRepeatedNumbers({ season: { year: { lte: u.currentYear } } });

  return (
    <>
      <PageHeader title="Season Simulator" kicker="Simulation Center · admin only" back={{ href: "/admin/simulation", label: "Simulation Center" }} />
      <SimulatedBanner />
      <div className="max-w-3xl space-y-6">
        <Notice>
          Runs the season&apos;s races in schedule order and scores every one with the archive&apos;s points engine. Between races it carries only what is
          explicitly modeled: confidence after wins, top fives and self-made crashes; title pressure late in the season; and the points order for fields set by
          points. Equipment development, injuries and team changes during a season are not modeled. Simulating a locked season is allowed; it never changes
          the season.
        </Notice>
        <AdminForm action={startSimulationAction} submitLabel="Simulate season">
          <Hidden name="type" value="SEASON" />
          <Select
            name="seasonId"
            label="Season (its races form the schedule)"
            required
            placeholder="—"
            options={seasons.map((s) => ({ value: s.id, label: `${s.year} ${seriesNameIn(s.series, s.year)} · ${s._count.races} races${s.isLocked ? " · locked" : ""}` }))}
          />
          <RepeatedNumbersNotice races={repeated} />
          <ParticipantsField />
          <PointsAndField pointsSystems={pointsSystems} allowLimit />
          <SeedAndKey submissionKey={randomUUID()} />
        </AdminForm>
        <Planned title="Schedules outside the archive">
          A season schedule built by hand (races that have no Season record yet). Until then, the schedule comes from an existing season.
        </Planned>
      </div>
    </>
  );
}
