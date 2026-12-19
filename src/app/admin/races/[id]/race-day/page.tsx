import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/AdminForm";
import { Checkbox, FieldRow, Fieldset, NumberField, Select, TextArea, TextField } from "@/components/admin/fields";
import { DataStatusPill, RaceTabs, ResultsStatePill } from "@/components/admin/RaceTabs";
import { RowsEditor } from "@/components/admin/RowsEditor";
import { Card, EmptyRow, Notice, PageHeader, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { displayName, fmtDecimal } from "@/lib/format";
import { DATA_CATEGORY_LABELS, DATA_STATUS_LABELS, DATA_STATUS_VALUES, POLE_METHOD_LABELS, POLE_METHODS, WEATHER_LABELS, WEATHER_OUTCOMES } from "@/lib/validation/results";
import { analyzeOneRace } from "@/stats/db";
import { DATA_CATEGORIES } from "@/stats/types";
import { saveCautionsAction, saveDataStatusAction, saveDelaysAction, saveRedFlagsAction, updateRaceDayAction } from "./actions";

export const metadata = { title: "Race day" };

const local = (d: Date | null) => (d ? d.toISOString().slice(0, 16) : "");
const str = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? "" : v.toString());

export default async function RaceDayPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const race = await db.race.findUnique({
    where: { id },
    include: {
      season: true,
      track: { select: { name: true } },
      entries: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }], include: { driver: true, team: { select: { name: true } } } },
      cautionPeriods: { orderBy: { number: "asc" }, include: { involved: true } },
      redFlags: { orderBy: { number: "asc" } },
      weatherDelays: { orderBy: { sequence: "asc" } },
      dataStatuses: true,
    },
  });
  if (!race) notFound();
  const analysis = await analyzeOneRace(db, id);
  const published = race.resultsState === "PUBLISHED";
  const entryOpts = race.entries.map((e) => ({
    value: e.id,
    label: `${e.carNumber ? `#${e.carNumber} ` : ""}${e.driver ? displayName(e.driver) : (e.recordedDriverName ?? "?")}`,
  }));
  const driverOpts = race.entries.filter((e) => e.driver).map((e) => ({ value: e.driverId!, label: `${e.carNumber ? `#${e.carNumber} ` : ""}${displayName(e.driver!)}` }));
  const laps = race.actualLaps ?? race.scheduledLaps;
  const leaders = race.entries.filter((e) => (e.lapsLed ?? 0) > 0).sort((a, b) => (b.lapsLed ?? 0) - (a.lapsLed ?? 0));
  const stat = analysis?.analysis.stat;
  const status = new Map(race.dataStatuses.map((d) => [d.category, d]));

  return (
    <>
      <PageHeader
        title={race.name}
        kicker={`${race.season.year} · ${race.round ? `Round ${race.round}` : "Non-points"} · ${race.track.name}`}
        back={{ href: `/admin/races?season=${race.seasonId}`, label: `${race.season.year} races` }}
        actions={<ResultsStatePill state={race.resultsState} />}
      />
      <RaceTabs raceId={id} active="race-day" />
      <SavedNotice saved={saved} />
      {race.season.isLocked && (
        <div className="mb-4">
          <Notice tone="warn">The {race.season.year} season is locked; changes will be refused until it is unlocked with a reason.</Notice>
        </div>
      )}
      {published && (
        <div className="mb-4">
          <Notice>Results are published: each save below is a correction that needs a reason and recalculates all statistics.</Notice>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <Card title="Weather, Running Order Summary, Pole & Fastest Lap">
            <AdminForm action={updateRaceDayAction.bind(null, id)} reasonField={published} submitLabel="Save race-day details">
              <Fieldset legend="Weather">
                <FieldRow cols={3}>
                  <Select name="weatherOutcome" label="Weather outcome" placeholder="— Unknown —" options={WEATHER_OUTCOMES.map((w) => ({ value: w, label: WEATHER_LABELS[w] }))} defaultValue={race.weatherOutcome} />
                  <Select name="rain" label="Rain" placeholder="— Unknown —" options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No" }]} defaultValue={race.rain === null ? "" : race.rain ? "yes" : "no"} />
                  <NumberField name="temperatureF" label="Temperature (°F)" defaultValue={race.temperatureF} />
                </FieldRow>
                <FieldRow>
                  <TextField name="weather" label="Conditions" defaultValue={race.weather} placeholder="e.g. Overcast, showers after lap 140" />
                  <TextField name="trackConditions" label="Track conditions" defaultValue={race.trackConditions} placeholder="e.g. Green, slick" />
                </FieldRow>
                <FieldRow cols={3}>
                  <TextField name="originalDate" label="Originally scheduled (if postponed)" defaultValue={race.originalDate ? race.originalDate.toISOString().slice(0, 10) : ""} placeholder="YYYY-MM-DD" />
                  <NumberField name="weatherDelayCount" label="Number of delays (total)" defaultValue={race.weatherDelayCount} hint="Blank = count the itemised delays below." />
                  <NumberField name="weatherDelayMinutes" label="Total delay (minutes)" defaultValue={race.weatherDelayMinutes} hint="Blank = add up the itemised delays." />
                </FieldRow>
                <TextField name="shortenedReason" label="Why the race was shortened" defaultValue={race.shortenedReason} placeholder="e.g. rain, darkness" />
                <TextArea name="weatherNotes" label="Weather notes" rows={2} defaultValue={race.weatherNotes} />
                <p className="text-xs text-ink-3">
                  Scheduled and actual laps/distance are on the Race tab ({race.scheduledLaps ?? "?"} scheduled, {race.actualLaps ?? "?"} run). A weather-shortened race is
                  still a completed race; a delay never changes finishing positions.
                </p>
              </Fieldset>
              <Fieldset legend="Cautions, leaders and margin (official totals)">
                <FieldRow cols={4}>
                  <NumberField name="cautions" label="Cautions" defaultValue={race.cautions} hint="Blank = count itemised." />
                  <NumberField name="cautionLaps" label="Caution laps" defaultValue={race.cautionLaps} />
                  <NumberField name="leaders" label="Different leaders" defaultValue={race.leaders} hint="Blank = derive from laps led." />
                  <NumberField name="leadChanges" label="Lead changes" defaultValue={race.leadChanges} />
                </FieldRow>
                <FieldRow cols={3}>
                  <TextField name="marginOfVictory" label="Margin (as reported)" defaultValue={race.marginOfVictory} placeholder="e.g. 2 car lengths, under caution" />
                  <NumberField name="marginLaps" label="Margin — laps" defaultValue={race.marginLaps} hint="0 when on the lead lap." />
                  <NumberField name="marginSeconds" label="Margin — seconds" decimal defaultValue={str(race.marginSeconds)} />
                </FieldRow>
              </Fieldset>
              <Fieldset legend="Lap leaders (when lap counts are incomplete)">
                <FieldRow>
                  <Select name="mostLapsLedEntryId" label="Led the most laps (documented)" placeholder="— Not established —" options={entryOpts} defaultValue={race.mostLapsLedEntryId} hint="Set when a source names the most-laps leader but laps led are not all known. Leave blank if it cannot be established: nobody then receives that bonus." />
                  <Checkbox name="lapLeadersComplete" label="Every lap leader is recorded" hint="Cars not marked as leading did not lead. Leave unticked when the list may be incomplete." defaultChecked={race.lapLeadersComplete} />
                </FieldRow>
                <p className="text-xs text-ink-3">Mark individual leaders in the results grid (“Led a lap?”). Missing lap-leader information is never treated as zero: unknown bonuses show as possible points only.</p>
              </Fieldset>
              <Fieldset legend="Pole and fastest lap">
                <FieldRow>
                  <Select name="poleEntryId" label="Official pole winner" placeholder="— Not recorded —" options={entryOpts} defaultValue={race.poleEntryId} hint="Only an officially recorded pole counts; it is never taken from qualifying position 1." />
                  <Select name="poleMethod" label="How the pole was decided" options={POLE_METHODS.map((m) => ({ value: m, label: POLE_METHOD_LABELS[m] }))} defaultValue={race.poleMethod} />
                </FieldRow>
                <Checkbox name="poleNotAwarded" label="No official pole was awarded" hint="e.g. qualifying rained out and the field set by points." defaultChecked={race.poleNotAwarded} />
                <p className="text-xs text-ink-3">A pole winner who does not start receives nothing, and the bonus is not passed to anyone else.</p>
                <FieldRow cols={4}>
                  <Select name="fastestLapEntryId" label="Fastest race lap — car" placeholder="— Unknown —" options={entryOpts} defaultValue={race.fastestLapEntryId} />
                  <NumberField name="fastestLapTimeSec" label="Time (sec)" decimal defaultValue={str(race.fastestLapTimeSec)} />
                  <NumberField name="fastestLapSpeedMph" label="Speed (mph)" decimal defaultValue={str(race.fastestLapSpeedMph)} />
                  <NumberField name="fastestLapNumber" label="On lap" defaultValue={race.fastestLapNumber} />
                </FieldRow>
                <p className="text-xs text-ink-3">The fastest race lap is separate from qualifying speed and from the pole; it never affects either.</p>
              </Fieldset>
            </AdminForm>
          </Card>

          <Card title="Weather Delays (itemised)">
            <RowsEditor
              action={saveDelaysAction.bind(null, id)}
              requireReason={published}
              addLabel="+ Add delay"
              saveLabel="Save delays"
              emptyText="No delays itemised."
              columns={[
                { name: "lap", label: "Lap", type: "int", placeholder: "0 = pre-race" },
                { name: "durationMinutes", label: "Minutes", type: "int" },
                { name: "startedAt", label: "Stopped at", type: "datetime", width: "w-44" },
                { name: "resumedAt", label: "Resumed at", type: "datetime", width: "w-44" },
                { name: "reason", label: "Reason", type: "text", width: "w-32", placeholder: "rain, lightning…" },
                { name: "notes", label: "Notes", type: "text" },
              ]}
              initialRows={race.weatherDelays.map((d) => ({ id: d.id, lap: str(d.lap), durationMinutes: str(d.durationMinutes), startedAt: local(d.startedAt), resumedAt: local(d.resumedAt), reason: d.reason ?? "", notes: d.notes ?? "" }))}
            />
          </Card>

          <Card title="Cautions (itemised)">
            <p className="text-xs text-ink-3 mb-2">
              The official totals above are what counts; itemised cautions describe them and are never added on top. Laps blank = green lap − start lap.
            </p>
            <RowsEditor
              action={saveCautionsAction.bind(null, id)}
              requireReason={published}
              addLabel="+ Add caution"
              saveLabel="Save cautions"
              emptyText="No cautions itemised."
              columns={[
                { name: "startLap", label: "Start lap", type: "int" },
                { name: "greenLap", label: "Green lap", type: "int" },
                { name: "laps", label: "Laps", type: "int" },
                { name: "reason", label: "Reason", type: "text", placeholder: "accident, debris, oil…" },
                { name: "involved", label: "Drivers involved (Ctrl-click)", type: "multi", options: driverOpts },
                { name: "notes", label: "Notes", type: "text" },
              ]}
              initialRows={race.cautionPeriods.map((c) => ({ id: c.id, startLap: str(c.startLap), greenLap: str(c.greenLap), laps: str(c.laps), reason: c.reason ?? "", involved: c.involved.map((i) => i.personId), notes: c.notes ?? "" }))}
            />
          </Card>

          <Card title="Red Flags">
            <p className="text-xs text-ink-3 mb-2">A red flag stops the race. Its time is never counted as caution laps. Minutes blank = resumed − stopped.</p>
            <RowsEditor
              action={saveRedFlagsAction.bind(null, id)}
              requireReason={published}
              addLabel="+ Add red flag"
              saveLabel="Save red flags"
              emptyText="No red flags recorded. (Mark Red flags as Verified below to record that there were none.)"
              columns={[
                { name: "lap", label: "Lap", type: "int" },
                { name: "reason", label: "Reason", type: "text" },
                { name: "durationMinutes", label: "Minutes", type: "int" },
                { name: "startedAt", label: "Stopped at", type: "datetime", width: "w-44" },
                { name: "resumedAt", label: "Resumed at", type: "datetime", width: "w-44" },
                { name: "notes", label: "Notes", type: "text" },
              ]}
              initialRows={race.redFlags.map((f) => ({ id: f.id, lap: str(f.lap), reason: f.reason ?? "", durationMinutes: str(f.durationMinutes), startedAt: local(f.startedAt), resumedAt: local(f.resumedAt), notes: f.notes ?? "" }))}
            />
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Lap Leaders">
            <p className="text-xs text-ink-3 mb-2">From laps led in the results grid.</p>
            <table className="agate">
              <thead><tr><th>Driver</th><th>Car</th><th className="r">Led</th><th className="r">%</th></tr></thead>
              <tbody>
                {leaders.length === 0 && <EmptyRow cols={4}>No laps led entered.</EmptyRow>}
                {leaders.map((e) => (
                  <tr key={e.id}>
                    <td>{e.driver ? displayName(e.driver) : e.recordedDriverName}<div className="text-[0.65rem] text-ink-3">{e.team?.name}</div></td>
                    <td className="num">{e.carNumber}</td>
                    <td className="r">{e.lapsLed}</td>
                    <td className="r">{laps ? fmtDecimal(((e.lapsLed ?? 0) * 100) / laps, 1) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {stat && (
              <p className="text-xs mt-2">
                Leaders: <strong>{stat.leaders ?? "unknown"}</strong> · Lead changes: <strong>{stat.leadChanges ?? "unknown"}</strong> · Laps led accounted:{" "}
                <strong>{leaders.reduce((s, e) => s + (e.lapsLed ?? 0), 0)}</strong> of {race.actualLaps ?? "?"}
              </p>
            )}
          </Card>
          <Card title="Calculated Totals">
            {stat ? (
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                <dt className="text-ink-3">Cautions</dt><dd className="num">{stat.cautions ?? "unknown"}</dd>
                <dt className="text-ink-3">Caution laps</dt><dd className="num">{stat.cautionLaps ?? "unknown"}</dd>
                <dt className="text-ink-3">Red flags</dt><dd className="num">{stat.redFlags ?? "unknown"}</dd>
                <dt className="text-ink-3">Red-flag minutes</dt><dd className="num">{stat.redFlagMinutes ?? "unknown"}</dd>
                <dt className="text-ink-3">Weather delays</dt><dd className="num">{stat.weatherDelays ?? "unknown"}</dd>
                <dt className="text-ink-3">Delay minutes</dt><dd className="num">{stat.weatherMinutes ?? "unknown"}</dd>
                <dt className="text-ink-3">Delayed</dt><dd>{stat.isDelayed === null ? "unknown" : stat.isDelayed ? "yes" : "no"}</dd>
                <dt className="text-ink-3">Shortened</dt><dd>{stat.isShortened === null ? "unknown" : stat.isShortened ? "yes" : "no"}</dd>
              </dl>
            ) : null}
            {stat && stat.issues.length > 0 && (
              <ul className="mt-3 text-xs space-y-1">
                {stat.issues.map((i, n) => (
                  <li key={n} className={i.level === "error" ? "text-red" : "text-warn"}>{i.level === "error" ? "✗" : "!"} {i.message}</li>
                ))}
              </ul>
            )}
            <p className="text-xs text-ink-3 mt-2">Same calculation the statistics engine uses. <Link className="link" href={`/admin/races/${id}/results`}>Results grid</Link></p>
          </Card>
          <Card title="Data Completeness">
            <AdminForm action={saveDataStatusAction.bind(null, id)} reasonField={published} submitLabel="Save completeness" compact>
              <table className="agate">
                <tbody>
                  {DATA_CATEGORIES.map((c) => (
                    <tr key={c}>
                      <td className="align-top pt-2">
                        <div className="text-sm font-semibold">{DATA_CATEGORY_LABELS[c]}</div>
                        <div className="mt-0.5">{stat && <DataStatusPill status={stat.completeness[c].status} />}</div>
                      </td>
                      <td>
                        <select name={`status_${c}`} defaultValue={status.get(c)?.status ?? ""} className="field-input text-sm" aria-label={`${DATA_CATEGORY_LABELS[c]} status`}>
                          <option value="">Derive from data</option>
                          {DATA_STATUS_VALUES.map((v) => <option key={v} value={v}>{DATA_STATUS_LABELS[v]}</option>)}
                        </select>
                        <input name={`notes_${c}`} defaultValue={status.get(c)?.notes ?? ""} placeholder="Source / notes" className="field-input text-xs mt-1" aria-label={`${DATA_CATEGORY_LABELS[c]} notes`} />
                        {stat && stat.completeness[c].gaps.length > 0 && <div className="text-[0.65rem] text-warn mt-0.5">{stat.completeness[c].gaps.join("; ")}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminForm>
          </Card>
        </div>
      </div>
    </>
  );
}
