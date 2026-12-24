import { randomUUID } from "node:crypto";
import { AdminForm } from "@/components/admin/AdminForm";
import { Hidden, Select } from "@/components/admin/fields";
import { Planned, SimulatedBanner } from "@/components/admin/simulation";
import { Notice, PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { seriesNameIn } from "@/lib/queries/public";
import { getUniverse } from "@/lib/universe";
import { ActionButton } from "@/components/admin/ActionButton";
import { wronglyWithdrawn } from "@/domain/death";
import { restoreWithdrawnAction, startSimulationAction } from "../actions";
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
  // Entries still withdrawn for an earlier driver although the driver now in the car can race.
  const stranded = new Map<number, { drivers: Set<string>; entries: number; published: number }>();
  for (const e of await wronglyWithdrawn(db)) {
    const y = e.race.season.year;
    const row = stranded.get(y) ?? { drivers: new Set<string>(), entries: 0, published: 0 };
    row.drivers.add(`${e.driver!.firstName} ${e.driver!.lastName}${e.team ? ` (${e.carNumber ? `#${e.carNumber} ` : ""}${e.team.name})` : ""}`);
    row.entries++;
    if (e.race.resultsState === "PUBLISHED") row.published++;
    stranded.set(y, row);
  }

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
        {[...stranded].sort(([a], [b]) => a - b).map(([year, r]) => (
          <Notice key={year} tone="warn">
            <p>
              <strong>{year}:</strong> {[...r.drivers].join(", ")} {r.drivers.size === 1 ? "is" : "are"} withdrawn from {r.entries}{" "}
              {r.entries === 1 ? "race" : "races"}. The car was withdrawn when its earlier driver died or retired, and it stayed withdrawn when the new driver
              took it, so a simulation leaves the driver out.
              {r.published > 0 && ` ${r.published} of these races already have approved results: after putting the driver back, simulate ${year} again and approve it to give the driver results there.`}
            </p>
            <div className="mt-2">
              <ActionButton action={restoreWithdrawnAction.bind(null, year)} label={`Put them back in the ${year} races`} variant="secondary" />
            </div>
          </Notice>
        ))}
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
