import { displayName } from "@/lib/format";
import Link from "next/link";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, Select, TextArea, TextField } from "@/components/admin/fields";
import { SimulatedBanner, StatusPill } from "@/components/admin/simulation";
import { EmptyRow, Notice, PageHeader, SavedNotice } from "@/components/admin/ui";
import { LINEUP_KINDS, lineup, offseasonState } from "@/domain/silly-season";
import { db } from "@/lib/db";
import { sortName } from "@/lib/format";
import { getUniverse } from "@/lib/universe";
import { bulkDecideMovesAction, decideMoveAction, ownMoveAction, runSillySeasonAction } from "../actions";
import { BulkDecide, type BulkAction } from "@/components/admin/BulkDecide";
import { SEASON_REF } from "@/lib/series";

const BULK: BulkAction[] = [
  { value: "APPROVE", label: "Approve", noteRule: "optional", notePlaceholder: "Recorded with every decision" },
  { value: "REJECT", label: "Reject", noteRule: "optional", notePlaceholder: "Why (blank: “Rejected on the Silly Season page.”)" },
];

export const metadata = { title: "Silly Season" };
export const maxDuration = 60;

const OPEN = ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"];

export default async function SillySeasonPage({ searchParams }: { searchParams: Promise<{ year?: string; saved?: string; suggested?: string; bulk?: string; driver?: string }> }) {
  const sp = await searchParams;
  const u = await getUniverse();
  const seasons = await db.season.findMany({ where: { series: { isPremier: true }, year: { lt: u.currentYear } }, orderBy: { year: "asc" }, select: { year: true } });
  // Default: the latest season with results.
  const latest = await db.race.findFirst({ where: { resultsState: "PUBLISHED", season: { series: { isPremier: true }, year: { lt: u.currentYear } } }, orderBy: { season: { year: "desc" } }, select: { season: SEASON_REF } });
  const year = /^\d{4}$/.test(sp.year ?? "") ? Number(sp.year) : (latest?.season.year ?? seasons[0]?.year ?? 1949);
  const next = year + 1;
  const [state, moves, cars] = await Promise.all([
    offseasonState(db, year),
    db.consequenceProposal.findMany({ where: { seasonYear: next, kind: { in: [...LINEUP_KINDS] as never[] } }, orderBy: { createdAt: "asc" } }),
    lineup(db, next),
  ]);
  const [people, teams] = await Promise.all([
    db.person.findMany({
      where: { OR: [{ id: { in: cars.map((c) => c.driverId) } }, { entriesAsDriver: { some: { race: { season: { year } } } } }, { roles: { has: "OWNER" }, ownerships: { some: { team: { entries: { some: { race: { season: { year: { in: [year, next] } } } } } } } } }] },
      select: { id: true, firstName: true, lastName: true, suffix: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    db.team.findMany({ where: { entries: { some: { race: { season: { year: { in: [year, next] } } } } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const pointsRaces = await db.race.count({ where: { season: { year: next, series: { isPremier: true } }, countsForPoints: true, status: { not: "CANCELLED" } } });
  const ripples = await db.rippleQuestion.findMany({ where: { status: "OPEN", year: next }, select: { id: true, title: true } });
  const makes = await db.manufacturer.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  const [pointsSystems, tracks, chiefs] = await Promise.all([
    db.pointsSystem.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.track.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.person.findMany({ where: { roles: { has: "CREW_CHIEF" } }, select: { id: true, firstName: true, lastName: true, suffix: true }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }] }),
  ]);
  const sponsors = await db.sponsor.findMany({ where: { status: "APPROVED" }, select: { id: true, name: true, firstYear: true }, orderBy: { name: "asc" } });
  const inLineup = new Set(cars.map((c) => c.driverId));
  const everyone = people.map((p) => ({ value: p.id, label: sortName(p) }));
  const open = moves.filter((m) => OPEN.includes(m.status));
  const decided = moves.filter((m) => !OPEN.includes(m.status));

  return (
    <>
      <PageHeader title="Silly Season" kicker={`Between ${year} and ${next} · admin only`} back={{ href: "/admin/simulation", label: "Simulation Center" }} />
      <SavedNotice saved={sp.saved} />
      <SimulatedBanner>Suggestions only. A move changes the {next} entry lists when you approve it, and not before.</SimulatedBanner>

      {ripples.length > 0 && (
        <div className="mb-4">
          <Notice>
            {ripples.length === 1 ? "One ripple effect bears" : `${ripples.length} ripple effects bear`} on {next} and must be decided before a {next} simulation can be approved:{" "}
            {ripples.map((q) => q.title).join("; ")}. <Link className="link" href="/admin/simulation/ripples">Decide them</Link>.
          </Notice>
        </div>
      )}
      <form className="flex flex-wrap items-end gap-3 mb-4 text-sm" method="get">
        <label>
          <span className="display text-xs font-semibold tracking-wider text-ink-2 block">Season just finished</span>
          <select name="year" defaultValue={String(year)} className="field-input">{seasons.map((s) => <option key={s.year} value={s.year}>{s.year}</option>)}</select>
        </label>
        <button className="btn btn-sm" type="submit">Show</button>
      </form>

      <div className="space-y-8 max-w-5xl">
        <section>
          <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Suggested moves</h2>
          {sp.suggested === "0" && <div className="mb-3"><Notice>No moves suggested: nothing in {year} differed enough from reality. Another seed may give a different offseason.</Notice></div>}
          {state.ready ? (
            <Notice tone="warn">{state.ready}</Notice>
          ) : (
            <div className="max-w-xl mb-4">
              <p className="text-sm mb-2">Compares the {year} results in this universe with the real {year} season and suggests who moves, who races on and which teams cut back. Running it again replaces suggestions you have not acted on.</p>
              <AdminForm action={runSillySeasonAction.bind(null, year)} submitLabel={`Suggest moves for ${next}`} compact>
                <TextField name="seed" label="Seed" placeholder="Blank = a new one" hint="The same seed and results give the same suggestions." />
              </AdminForm>
            </div>
          )}
          {sp.bulk && <div role="status" className="mt-4 border-l-4 border-ok bg-ok/10 px-3 py-2 text-sm">{sp.bulk}</div>}
          <div className="mt-4">
          <BulkDecide action={bulkDecideMovesAction.bind(null, year)} actions={BULK} noun={["move", "moves"]} selectable={open.length} formId="bulk-moves">
          <table className="agate" aria-label="Moves to decide">
            <thead><tr><th className="w-8"><span className="sr-only">Select</span></th><th>Move</th><th>Why</th><th>Effect</th><th>Decision</th></tr></thead>
            <tbody>
              {open.length === 0 && <EmptyRow cols={5}>No moves waiting for a decision.</EmptyRow>}
              {open.map((m) => (
                <tr key={m.id}>
                  <td><input type="checkbox" name="ids" value={m.id} form="bulk-moves" aria-label={`Select: ${m.title}`} /></td>
                  <td><Link className="link font-semibold" href={`/admin/simulation/consequences/${m.id}`}>{m.title}</Link></td>
                  <td className="text-xs">{m.whatHappened} {m.rationale}</td>
                  <td className="text-xs">{m.immediateEffects ?? "—"}</td>
                  <td>
                    <div className="flex gap-2">
                      <ActionButton action={decideMoveAction.bind(null, year, m.id, "APPROVE")} label="Approve" variant="primary" />
                      <ActionButton action={decideMoveAction.bind(null, year, m.id, "REJECT")} label="Reject" variant="secondary" />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </BulkDecide>
          </div>
          {decided.length > 0 && (
            <ul className="text-sm mt-3 space-y-1" aria-label="Decided moves">
              {decided.map((m) => <li key={m.id}><StatusPill status={m.status} /> <Link className="link" href={`/admin/simulation/consequences/${m.id}`}>{m.title}</Link></li>)}
            </ul>
          )}
        </section>

        <section className="max-w-3xl" id="own-move">
          <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">Your own move</h2>
          <AdminForm key={sp.driver ?? ""} action={ownMoveAction.bind(null, year)} submitLabel="Add move">
            <Select
              name="move"
              label={`What changes in ${next}`}
              required
              defaultValue={sp.driver ? "RACES" : undefined}
              options={[
                { value: "SWAP", label: "Two drivers trade rides" },
                { value: "SEAT", label: "A driver takes a team's car (its driver loses it)" },
                { value: "ADD", label: "A driver is added to every race" },
                { value: "RACES", label: `A driver runs more or fewer races in ${next} (Driver and Races)` },
                { value: "SIT_OUT", label: "A driver does not race" },
                { value: "RETIRE", label: `A driver retires after ${year} (out of every later season)` },
                { value: "WITHDRAW_TEAM", label: "A team drops a car or does not run" },
                { value: "SELL", label: "A team is sold (the buyer in the Driver field)" },
                { value: "CLOSE", label: `A team closes after ${year} (out of every later season)` },
                { value: "SPONSOR_JOIN", label: "A sponsor joins a team" },
                { value: "SPONSOR_LEAVE", label: `A sponsor leaves a team after ${year}` },
                { value: "MAKE_ENTER", label: "A manufacturer's factory enters (with the Team: its cars switch to the make)" },
                { value: "MAKE_WITHDRAW", label: `A manufacturer's factory withdraws after ${year}` },
                { value: "TEAM_MAKE_SWITCH", label: `A team switches its cars to another make for ${next} (Team and Manufacturer)` },
                { value: "RULE_MAKE_LIMIT", label: `Engine rules limit a manufacturer for ${next}` },
                { value: "RULE_PARITY", label: `New rules close the gap between the cars from ${next}` },
                { value: "RULE_POINTS", label: `A new points system from ${next}` },
                { value: "TRACK_JOIN", label: `A track joins the ${next} schedule` },
                { value: "TRACK_LEAVE", label: `A track leaves the ${next} schedule` },
                { value: "CREW_CHIEF_MOVE", label: `A crew chief joins the Team for ${next} (leaving his team; Team blank: he only leaves)` },
              ]}
            />
            <FieldRow>
              <Select name="driverId" label="Driver" placeholder="—" defaultValue={sp.driver} options={everyone} hint={`Everyone who raced in ${year} or is entered in ${next}, and the owners of its teams. For a sale: the buyer.`} />
              <Select name="otherDriverId" label="Trades with" placeholder="—" options={everyone.filter((p) => inLineup.has(p.value))} hint="Only for two drivers trading rides." />
            </FieldRow>
            <FieldRow>
              <Select name="teamId" label="Team" placeholder="—" options={teams.map((t) => ({ value: t.id, label: t.name }))} />
              <TextField name="carNumber" label="Car number" hint="Blank = any of the team's cars (dropping a team: all of them)." />
            </FieldRow>
            <NumberField name="races" label="Races" placeholder="—" hint={`Only for changing how many races a driver runs: the total for ${next}, out of ${pointsRaces} points races. Added races use the usual ride unless you choose a team or number above.`} />
            <Select name="sponsorId" label="Sponsor" placeholder="—" options={sponsors.map((s) => ({ value: s.id, label: `${s.name} (from ${s.firstYear})` }))} hint="Only for sponsor moves. Approved sponsors from the sponsor register (Simulation Center → Sponsors)." />
            <FieldRow>
              <Select name="manufacturerId" label="Manufacturer" placeholder="—" options={makes.map((m) => ({ value: m.id, label: m.name }))} hint="Only for manufacturer moves, a team switching make, and engine limits." />
              <Select name="pointsSystemId" label="Points system" placeholder="—" options={pointsSystems.map((p) => ({ value: p.id, label: p.name }))} hint="Only for a points change." />
            </FieldRow>
            <FieldRow>
              <Select name="trackId" label="Track" placeholder="—" options={tracks.map((t) => ({ value: t.id, label: t.name }))} hint="Only for track moves." />
              <TextField name="raceDate" label="Race date" hint={`A track joining: YYYY-MM-DD in ${next}.`} />
            </FieldRow>
            <FieldRow>
              <TextField name="raceName" label="Race name" hint="A track joining." />
              <NumberField name="laps" label="Laps" hint="A track joining." />
            </FieldRow>
            <Select name="crewChiefId" label="Crew chief" placeholder="—" options={chiefs.map((c) => ({ value: c.id, label: displayName(c) }))} hint="Only for crew chief moves. Approved crew chiefs from the register (Simulation Center → Crew Chiefs)." />
            <TextArea name="reason" label="Why" required rows={2} />
          </AdminForm>
        </section>

        <section>
          <h2 className="display text-xl font-bold border-b-2 border-ink mb-3">{next} lineup as it stands</h2>
          <div className="overflow-x-auto">
          <table className="agate" aria-label={`${next} lineup`}>
            <thead><tr><th>Driver</th><th>Team</th><th>No.</th><th>Make</th><th>Races</th><th /></tr></thead>
            <tbody>
              {cars.length === 0 && <EmptyRow cols={6}>No entries in races still to be run.</EmptyRow>}
              {cars.map((c) => (
                <tr key={c.driverId}>
                  <td>{c.name}</td><td>{c.team ?? "—"}</td><td className="num">{c.carNumber ?? "—"}</td><td>{c.make ?? "—"}</td><td className="num">{c.races} <Link className="link text-xs" href={`/admin/simulation/silly-season?year=${year}&driver=${c.driverId}#own-move`} aria-label={`Change how many races ${c.name} runs`}>Change</Link></td>
                  <td className="text-xs">{c.changed ? "changed from reality" : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </section>
      </div>
    </>
  );
}
