import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, Select, TextField } from "@/components/admin/fields";
import { Card, Notice, PageHeader, SavedNotice } from "@/components/admin/ui";
import { rideLabel, seasonRides } from "@/domain/season-rides";
import { manufacturerOptions, teamOptions } from "@/lib/admin-options";
import { db } from "@/lib/db";
import { changeSeasonRideAction, removeDriverAction } from "../../../actions";

export const metadata = { title: "Change or remove a driver" };

export default async function SeasonDriverPage({ params, searchParams }: { params: Promise<{ id: string; personId: string }>; searchParams: Promise<{ saved?: string }> }) {
  const [{ id, personId }, { saved }] = await Promise.all([params, searchParams]);
  const [season, [driver], teams, makes] = await Promise.all([
    db.season.findUnique({ where: { id }, select: { year: true, isLocked: true } }),
    seasonRides(id, personId),
    teamOptions(),
    manufacturerOptions(),
  ]);
  if (!season || !driver) notFound();
  const published = driver.entries.some((e) => e.race.resultsState === "PUBLISHED");
  return (
    <>
      <PageHeader title={`${driver.name}, ${season.year}`} kicker="Driver in the season" back={{ href: `/admin/seasons/${id}/drivers`, label: `${season.year} Drivers, Numbers & Teams` }} />
      <SavedNotice saved={saved} />
      {season.isLocked && <div className="mb-4"><Notice tone="warn">This season is <strong>locked</strong>. Unlock it on the season page before changing it.</Notice></div>}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="space-y-6 min-w-0">
        <Card title="Change">
          <AdminForm action={changeSeasonRideAction.bind(null, id, personId)} submitLabel="Save change" reasonField>
            <Select
              name="races"
              label="Which races"
              required
              options={[{ value: "ALL", label: `The whole season (${driver.entries.length} ${driver.entries.length === 1 ? "race" : "races"})` }, ...(driver.rides.length > 1 ? driver.rides.map((r) => ({ value: r.key, label: `Only as ${rideLabel(r)}` })) : [])]}
              defaultValue="ALL"
            />
            <FieldRow cols={3}>
              <TextField name="carNumber" label="New number" placeholder="Keep" hint="Blank = no change." />
              <Select name="teamId" label="New team" placeholder="— Keep —" options={teams.map((t) => ({ value: t.id, label: t.label }))} />
              <Select name="manufacturerId" label="New make" placeholder="— Keep —" options={makes.map((m) => ({ value: m.id, label: m.label }))} />
            </FieldRow>
            <Select
              name="onTaken"
              label="If another driver already has the number"
              options={[{ value: "STOP", label: "Stop and tell me who" }, { value: "SWAP", label: "Trade numbers with them in those races" }]}
              defaultValue="STOP"
            />
          </AdminForm>
          <p className="text-xs text-ink-3 mt-3">
            Finishes, laps and other results stay as they are; owners&apos; points and team statistics follow the new number and team. Race articles that name the old ones are rewritten shortly after you save; articles you edited yourself are marked for review instead. Only {season.year} changes.
            {published && " Some of these races have published results, so a reason is required."}
          </p>
        </Card>
        {!season.isLocked && (
          <Card title="Remove from the season">
            <p className="text-sm mb-3">
              Takes {driver.name} out of every {season.year} race, as if they had not raced. To remove them from one race only, use Remove next to that race.
            </p>
            <ActionButton
              action={removeDriverAction.bind(null, id, personId, null)}
              label={`Remove from all ${driver.entries.length} ${season.year} ${driver.entries.length === 1 ? "race" : "races"}`}
              confirm={`Remove ${driver.name} from all ${driver.entries.length} ${season.year} races? There is no undo button.`}
            >
              <input name="_reason" defaultValue="Did not race" className="field-input" aria-label="Reason" />
            </ActionButton>
            <p className="text-xs text-ink-3 mt-3">
              In races with results, cars behind move up a place and take that place&apos;s prize money, and points, standings and statistics are recalculated. Laps they led are left
              without a leader. Other seasons and the driver&apos;s own page stay. Race articles are rewritten shortly after; ones you edited are marked for review.
            </p>
          </Card>
        )}
        </div>
        <Card title="Races">
          <div className="overflow-x-auto">
          <table className="agate" aria-label="Races this season">
            <thead><tr><th className="r">#</th><th>Race</th><th className="r">Car</th><th>Team</th><th>Make</th><th className="r">Fin</th><th /></tr></thead>
            <tbody>
              {driver.entries.map((e) => (
                <tr key={e.id}>
                  <td className="r text-ink-3">{e.race.sequence}</td>
                  <td><Link className="link" href={`/admin/races/${e.race.id}/results`}>{e.race.name}</Link></td>
                  <td className="r">{e.carNumber ?? "—"}</td>
                  <td className="text-xs">{e.team?.name ?? "—"}</td>
                  <td className="text-xs">{e.manufacturer?.name ?? "—"}</td>
                  <td className="r">{e.finishPosition ?? "—"}</td>
                  <td>{!season.isLocked && <ActionButton action={removeDriverAction.bind(null, id, personId, e.race.id)} label="Remove" confirm={`Remove ${driver.name} from the ${e.race.name}?`} hidden={{ _reason: "Did not race" }} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </Card>
      </div>
    </>
  );
}
