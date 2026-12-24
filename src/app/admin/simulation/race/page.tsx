import { randomUUID } from "node:crypto";
import Link from "next/link";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, Fieldset, Hidden, NumberField, Select, TextField } from "@/components/admin/fields";
import { SimulatedBanner } from "@/components/admin/simulation";
import { Notice, PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { getUniverse } from "@/lib/universe";
import { startSimulationAction } from "../actions";
import { ConditionFields, ParticipantsField, PointsAndField, SeedAndKey } from "../RunFields";
import { RepeatedNumbersNotice, racesWithRepeatedNumbers } from "../repeated";
import { seriesWhere, type SeriesKind } from "@/lib/series";

export const metadata = { title: "Race Simulator" };

export default async function RaceSimulatorPage({ searchParams }: { searchParams: Promise<{ year?: string; series?: string }> }) {
  const sp = await searchParams;
  const u = await getUniverse();
  const kind: SeriesKind = sp.series === "grand-national" ? "grand-national" : "premier";
  const years = (await db.season.findMany({ where: { series: seriesWhere(kind), year: { lte: u.currentYear } }, select: { year: true }, distinct: ["year"], orderBy: { year: "desc" } })).map((s) => s.year);
  const year = sp.year && years.includes(Number(sp.year)) ? Number(sp.year) : (years[0] ?? null);
  const [races, layouts, pointsSystems] = await Promise.all([
    year
      ? db.race.findMany({
          where: { season: { year, series: seriesWhere(kind) }, status: { not: "CANCELLED" } },
          orderBy: { sequence: "asc" },
          select: { id: true, name: true, round: true, scheduledLaps: true, track: { select: { name: true } }, _count: { select: { entries: true } } },
        })
      : [],
    db.trackLayout.findMany({ select: { id: true, name: true, track: { select: { name: true } } }, orderBy: [{ track: { name: "asc" } }, { name: "asc" }] }),
    db.pointsSystem.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const repeated = year ? await racesWithRepeatedNumbers({ season: { year, series: seriesWhere(kind) } }) : [];
  const key = randomUUID();

  return (
    <>
      <PageHeader title="Race Simulator" kicker="Simulation Center · admin only" back={{ href: "/admin/simulation", label: "Simulation Center" }} />
      <SimulatedBanner />
      <div className="max-w-3xl space-y-6">
        <Notice>
          The race runs on the server in the background: qualifying or the era&apos;s way of setting the field, then lap by lap with pace, tire wear, pit stops,
          passing, mechanical failures, driver errors, contact and cautions, all decided by the ratings, era settings, track and conditions in force for the
          season, and by the seed. It is scored with the archive&apos;s own points engine. Results are stored with the run; approving the run enters them in the archive as canon.
        </Notice>

        <section>
          <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">From an archive race</h2>
          <form method="get" className="flex items-end gap-3 mb-3 text-sm">
            <label>
              <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Season</span>
              <select name="year" defaultValue={year ?? ""} className="field-input">{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>
            </label>
            <label>
              <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Series</span>
              <select name="series" defaultValue={kind} className="field-input"><option value="premier">Cup Series</option><option value="grand-national">Grand National</option></select>
            </label>
            <button className="btn btn-sm" type="submit">Show races</button>
          </form>
          {races.length === 0 ? (
            <p className="text-sm text-ink-3">No races on file for this season.</p>
          ) : (
            <AdminForm action={startSimulationAction} submitLabel="Simulate race">
              <Hidden name="type" value="RACE" />
              <Select
                name="raceId"
                label="Race"
                required
                options={races.map((r) => ({ value: r.id, label: `${r.round ? `R${r.round} ` : ""}${r.name} — ${r.track.name} · ${r.scheduledLaps ?? "?"} laps · ${r._count.entries} entries` }))}
              />
              <p className="text-xs text-ink-3">Track, scheduled laps, points system and the entry list come from the race record. A race without scheduled laps cannot be simulated until they are entered.</p>
              <RepeatedNumbersNotice races={repeated} />
              <ParticipantsField />
              <PointsAndField pointsSystems={pointsSystems} />
              <ConditionFields />
              <SeedAndKey submissionKey={key} />
            </AdminForm>
          )}
        </section>

        <section>
          <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Custom race</h2>
          <p className="text-sm text-ink-2 mb-2">A race that is not in the archive: any layout, distance and field of real drivers already in the archive. Seasons after {u.currentYear} cannot be simulated.</p>
          <AdminForm action={startSimulationAction} submitLabel="Simulate custom race">
            <Hidden name="type" value="RACE" />
            <Hidden name="submissionKey" value={randomUUID()} />
            <FieldRow cols={3}>
              <NumberField name="year" label="Season" required />
              <TextField name="name" label="Race name" placeholder="Custom race" />
              <NumberField name="round" label="Points round" hint="Blank = non-points." />
            </FieldRow>
            <FieldRow>
              <Select name="layoutId" label="Track layout" required placeholder="—" options={layouts.map((l) => ({ value: l.id, label: `${l.track.name} — ${l.name}` }))} />
              <NumberField name="scheduledLaps" label="Scheduled laps" required />
            </FieldRow>
            <ParticipantsField required />
            <PointsAndField pointsSystems={pointsSystems} />
            <ConditionFields />
            <Fieldset legend="Reproducibility">
              <TextField name="seed" label="Seed" placeholder="Blank = generate one" />
            </Fieldset>
          </AdminForm>
        </section>
        <p className="text-sm"><Link className="link" href="/admin/simulation/runs">Simulation history →</Link></p>
      </div>
    </>
  );
}
