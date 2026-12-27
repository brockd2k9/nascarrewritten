/**
 * Enter the 1987–1991 expansion (docs/canon/expansion-1987-1991), and 1992
 * on the same rules: the Cup schedules with Texas World Speedway in late July,
 * the NASCAR Grand National Series and its 26-race schedules, the shared race
 * weekends, the decisions and research tasks behind them, and a draft season
 * plan for each year. Cars the administrator added without a driver (OPEN_SEATS)
 * are entered as open seats, filled later in the silly season.
 *
 *   npx tsx --conditions=react-server scripts/expansion-1987-1991-enter.ts            # say what would be entered
 *   npx tsx --conditions=react-server scripts/expansion-1987-1991-enter.ts --commit   # enter
 *
 * No results, nothing published, approved, completed or locked. Cup entries
 * are the real lineups less anyone the universe has already ruled out (dead,
 * retired, or on a team that has closed); the seats they leave are listed in
 * the plan, never filled. Grand National seasons get schedules only: their
 * entries need team research and the administrator's approval.
 *
 * Runs on every production deploy, so it never touches work already there:
 * - a season that already has races, or is locked, is left alone (and said so);
 * - a step entered before is never entered again, even if since changed;
 * - existing tracks, layouts, people, teams and makes are reused, never edited.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { db, type Tx } from "@/lib/db";
import { audited, type ChangeLog } from "@/domain/audit";
import { slugify } from "@/lib/slug";
import { GRAND_NATIONAL_NAME, GRAND_NATIONAL_SLUG } from "@/lib/series";
import type { TrackShape, TrackSurface } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { personName } from "./schedules-enter-lib";
import { exclusion, OPEN_SEAT, universeDeath } from "@/lib/expansion";

const DIR = "docs/canon/expansion-1987-1991";
const YEARS = [1987, 1988, 1989, 1990, 1991, 1992];
const commit = process.argv.includes("--commit");
const REASON = "1987–1991 expansion with Texas World Speedway and the Grand National Series, requested by the administrator on December 26, 2026";

interface LayoutDef { name: string; miles: number | null; surface: TrackSurface; shape: TrackShape; from: number | null; to: number | null }
interface TrackDef { name: string; city: string; state: string; country: string; layouts: LayoutDef[] }
type EntryDef = [string, string | null, string | null, string | null];
interface RaceDef {
  name: string; date: string; track: string; layout: string; laps: number; miles: number | null; purse: number | null;
  purseSource: "RECORDED" | "ESTIMATED" | "UNKNOWN"; exhibition?: true; entries: EntryDef[];
  /** The universe's own race (Texas World; Grand National fill dates). */
  alternateHistory?: boolean; scheduleNote?: string; entriesFrom?: string;
  basis?: string; distanceBasis?: string; sharedWithCup?: string | null; trackClass?: string;
}
interface Report { researchTasks: { venue: string; realSeasons?: number[]; task: string }[]; years: Record<string, { dropped: { race: string; track: string; why?: string }[] }> }
/** A Cup date moved from the real one (a proposal). */
const moved = (r: RaceDef) => !!r.scheduleNote && !r.alternateHistory;

const read = <T,>(file: string) => JSON.parse(readFileSync(file, "utf8")) as T;
export const summaries = {
  series: "Established the NASCAR Grand National Series",
  decisions: "Recorded the 1987–1991 expansion decisions",
  cup: (y: number) => `Entered the ${y} Cup schedule (1987–1991 expansion)`,
  gn: (y: number) => `Entered the ${y} Grand National schedule (1987–1991 expansion)`,
  weekends: (y: number) => `Linked the ${y} shared race weekends`,
  plan: (y: number) => `Drafted the ${y} Cup and Grand National plans`,
  blake: "Created Blake Roberts, the administrator's fictional driver",
  gnLineup: (y: number) => `Entered the ${y} Grand National lineups`,
  gnRatings: "Entered Grand National starting ratings",
  ride: (driver: string, year: number) => `Gave ${driver} a ${year} Grand National ride`,
  decisions1992: "Extended the expansion decisions to 1992",
  gnRatings1992: "Entered Grand National ratings for 1992",
  cupRatings1992: "Entered ratings for the 1992 Cup newcomers",
};

/**
 * Cars entered with no driver: seats the administrator fills in the silly
 * season with a SEAT change (team and car number). The simulator leaves an
 * open seat out of the race until then.
 */
interface OpenSeat { year: number; team: string; carNumber: string; make: string; skip: string[]; title: string; realWorld: string; decision: string }
const OPEN_SEATS: OpenSeat[] = [
  {
    year: 1992,
    team: "Penske Racing South",
    carNumber: "2",
    make: "Pontiac",
    // Invitation events a driver earns (pole winners; race winners): a car with no driver has no place in them.
    skip: ["Busch Clash", "The Winston"],
    title: "Penske Racing South's No. 2 Pontiac enters 1992 with an open seat",
    realWorld: "Rusty Wallace drove the No. 2 in every 1992 race. In this universe he died at North Wilkesboro on October 16, 1988.",
    decision: "The administrator's decision (December 27, 2026): add the Penske Racing No. 2 and leave the seat open for now, to be filled in the silly season.",
  },
];
const openSeatFor = (year: number, team: string | null, carNumber: string | null) => OPEN_SEATS.find((o) => o.year === year && o.team === team && o.carNumber === carNumber);
interface RideDef { driver: string; team: string; carNumber: string; make: string; why: string; secondCar: boolean; decision: string; displaced: Record<string, number>; approved?: boolean }
const GN_REASON = "Grand National lineups from the real fields, with the administrator's fictional driver Blake Roberts, requested on December 27, 2026";
/** The administrator's fictional driver (December 27, 2026). */
const BLAKE = {
  slug: "blake-roberts",
  firstName: "Blake",
  lastName: "Roberts",
  firstSeason: 1989,
  why: "Created by the administrator on December 27, 2026: Fireball Roberts's son, a driver of big potential working his way up, who enters the Grand National Series in 1989.",
  /** Rising ratings for a driver of big potential (Grand National regulars rate about 43). */
  ratings: { rawSpeed: [[1989, 47], [1990, 51], [1991, 54]], qualifying: [[1989, 49], [1990, 52], [1991, 55]] } as Record<string, [number, number][]>,
};

interface Known { id: string; deathDate: Date | null; retiredAfterYear: number | null }
interface KnownTeam { id: string; closedAfterYear: number | null; foundedYear: number | null }

class Register {
  readonly people = new Map<string, Known>();
  readonly teams = new Map<string, KnownTeam>();
  readonly makes = new Map<string, string>();
  async load() {
    for (const p of await db.person.findMany({ select: { id: true, slug: true, deathDate: true, retiredAfterYear: true } })) this.people.set(p.slug, { ...p, deathDate: universeDeath(p.slug, p.deathDate) });
    for (const t of await db.team.findMany({ select: { id: true, slug: true, name: true, closedAfterYear: true, foundedYear: true } })) this.teams.set(t.slug, t).set(slugify(t.name), t);
    for (const m of await db.manufacturer.findMany({ select: { id: true, slug: true, name: true } })) this.makes.set(m.slug, m.id).set(slugify(m.name), m.id);
  }
  person = (name: string) => this.people.get(slugify(name));
  team = (name: string | null) => (name ? this.teams.get(slugify(name)) : undefined);
  async ensure(tx: Tx, log: ChangeLog, entries: EntryDef[]) {
    const fresh = <T,>(map: Map<string, T>, names: (string | null)[]) => {
      const out = new Map<string, { id: string; slug: string; name: string }>();
      for (const name of names) {
        const slug = name && slugify(name);
        if (name && slug && !map.has(slug)) out.set(slug, { id: randomUUID(), slug, name });
      }
      return [...out.values()];
    };
    const people = fresh(this.people, entries.map((e) => e[0])).map(({ id, slug, name }) => ({ id, slug, ...personName(name), roles: ["DRIVER" as const], canonStatus: "HISTORICAL" as const }));
    const teams = fresh(this.teams, entries.map((e) => e[1])).map((t) => ({ ...t, canonStatus: "HISTORICAL" as const }));
    const makes = fresh(this.makes, entries.map((e) => e[3]));
    if (people.length) await tx.person.createMany({ data: people });
    if (teams.length) await tx.team.createMany({ data: teams });
    if (makes.length) await tx.manufacturer.createMany({ data: makes });
    await log.createdMany("Person", people);
    await log.createdMany("Team", teams);
    await log.createdMany("Manufacturer", makes);
    for (const p of people) this.people.set(p.slug, { id: p.id, deathDate: universeDeath(p.slug, null), retiredAfterYear: null });
    for (const t of teams) this.teams.set(t.slug, { id: t.id, closedAfterYear: null, foundedYear: null });
    for (const m of makes) this.makes.set(m.slug, m.id);
  }
}

async function layoutFor(tx: Tx, log: ChangeLog, tracks: TrackDef[], trackName: string, layoutName: string) {
  const def = tracks.find((t) => t.name === trackName);
  const layoutDef = def?.layouts.find((l) => l.name === layoutName);
  if (!def || !layoutDef) throw new Error(`tracks.json: no track "${trackName}" with layout "${layoutName}"`);
  const slug = slugify(def.name);
  let track = await tx.track.findFirst({ where: { OR: [{ slug }, { name: { equals: def.name, mode: "insensitive" } }] } });
  if (!track) {
    track = await tx.track.create({ data: { slug, name: def.name, city: def.city, state: def.state, country: def.country, canonStatus: "HISTORICAL" } });
    await log.created("Track", track);
  }
  let layout = await tx.trackLayout.findFirst({ where: { trackId: track.id, name: layoutDef.name } });
  if (!layout) {
    layout = await tx.trackLayout.create({ data: { trackId: track.id, name: layoutDef.name, lengthMiles: layoutDef.miles, surface: layoutDef.surface, shape: layoutDef.shape, validFrom: layoutDef.from, validTo: layoutDef.to } });
    await log.created("TrackLayout", layout);
  }
  return { trackId: track.id, layoutId: layout.id };
}

/** Race notes: where a figure is an estimate, a date moved, or the race is the universe's own. */
function notesOf(r: RaceDef): string | null {
  const n: string[] = [];
  if (r.scheduleNote) n.push(r.scheduleNote.endsWith(".") ? r.scheduleNote : `${r.scheduleNote}.`);
  else if (r.alternateHistory) n.push("Added in this universe to fill the schedule (proposal, needs approval).");
  if (r.entriesFrom) n.push(`Entries copied from the ${r.entriesFrom} as a starting point.`);
  if (r.purseSource === "ESTIMATED") n.push("The purse is an estimate, not a recorded figure.");
  if (r.purseSource === "UNKNOWN") n.push("Purse not yet researched.");
  if (r.basis) n.push(`Schedule basis: ${r.basis}.`);
  if (r.distanceBasis && r.distanceBasis !== "the real race distance") n.push(`Distance: ${r.distanceBasis}.`);
  return n.length ? n.join(" ") : null;
}

export interface Excluded { race: string; date: string; driver: string; team: string | null; carNumber: string | null; reason: string }

async function enterSeason(
  actor: { id: string },
  summary: string,
  seriesId: string,
  year: number,
  races: RaceDef[],
  tracks: TrackDef[],
  register: Register,
  points: { driver: string | null; owner: string | null },
  decisionFor: (r: RaceDef) => string | null,
) {
  const excluded: Excluded[] = [];
  await audited(
    actor,
    summary,
    async (tx, log) => {
      let season = await tx.season.findUnique({ where: { seriesId_year: { seriesId, year } } });
      if (!season) {
        season = await tx.season.create({
          data: { seriesId, year, scheduledRaceCount: races.filter((r) => !r.exhibition).length, driverPointsSystemId: points.driver, ownerPointsSystemId: points.owner, notes: "Points system carried forward from the previous Cup season; no new system without the administrator's approval." },
        });
        await log.created("Season", season);
      }
      await register.ensure(tx, log, races.flatMap((r) => r.entries));
      const venues = new Map<string, Awaited<ReturnType<typeof layoutFor>>>();
      const slugs = new Set<string>();
      let round = 0;
      const entries: (Prisma.RaceEntryCreateManyInput & { id: string })[] = [];
      const links = [];
      for (const [i, r] of races.entries()) {
        const key = `${r.track}|${r.layout}`;
        if (!venues.has(key)) venues.set(key, await layoutFor(tx, log, tracks, r.track, r.layout));
        const base = slugify(r.name);
        let slug = base;
        for (let n = 2; slugs.has(slug); n++) slug = `${base}-${n}`;
        slugs.add(slug);
        const counts = !r.exhibition;
        const race = await tx.race.create({
          data: {
            seasonId: season.id, sequence: i + 1, round: counts ? ++round : null, slug, name: r.name,
            date: new Date(`${r.date}T00:00:00Z`), ...venues.get(key)!,
            type: counts ? "POINTS" : "EXHIBITION", countsForPoints: counts, countsForWins: counts, countsForStats: counts,
            scheduledLaps: r.laps, scheduledDistanceMiles: r.miles, totalPurse: r.purse,
            canonStatus: r.alternateHistory ? "INVENTED" : moved(r) ? "ALTERED" : "UNREVIEWED",
            notes: notesOf(r),
          },
        });
        await log.created("Race", race);
        const note = decisionFor(r);
        if (note) links.push({ id: randomUUID(), noteId: note, raceId: race.id });
        let order = 0;
        for (const [driver, teamName, carNumber, makeName] of r.entries) {
          const who = register.person(driver);
          const team = register.team(teamName);
          const manufacturerId = makeName ? (register.makes.get(slugify(makeName)) ?? null) : null;
          const open = openSeatFor(year, teamName, carNumber);
          if (open) {
            // The car races without the real driver: an open seat, or no entry in an invitation event.
            if (!open.skip.includes(r.name)) entries.push({ id: randomUUID(), raceId: race.id, driverId: null, recordedDriverName: OPEN_SEAT, teamId: team?.id ?? null, carNumber, manufacturerId, sortOrder: order++, notes: `Open seat: no driver chosen yet (in reality ${driver}). Fill it in the silly season.` });
            continue;
          }
          const why = exclusion(r.date, year, who, team);
          if (why) {
            excluded.push({ race: r.name, date: r.date, driver, team: teamName, carNumber, reason: why });
            continue;
          }
          if (!who) throw new Error(`${year} ${r.name}: no person for "${driver}"`);
          entries.push({ id: randomUUID(), raceId: race.id, driverId: who.id, teamId: team?.id ?? null, carNumber, manufacturerId, sortOrder: order++ });
        }
      }
      for (let i = 0; i < entries.length; i += 1000) {
        const rows = entries.slice(i, i + 1000);
        await tx.raceEntry.createMany({ data: rows });
        await log.createdMany("RaceEntry", rows);
      }
      if (links.length) {
        await tx.divergenceLink.createMany({ data: links });
        await log.createdMany("DivergenceLink", links);
      }
    },
    { reason: REASON, rebuildStats: async () => false },
  );
  return excluded;
}

/** Blake Roberts: the person, his family link to Fireball Roberts, the decision and his ratings. */
async function createBlake(actor: { id: string }, register: Register) {
  await audited(actor, summaries.blake, async (tx, log) => {
    let blake = await tx.person.findUnique({ where: { slug: BLAKE.slug } });
    if (blake) throw new Error(`A person "${BLAKE.slug}" already exists: check it before creating the fictional driver.`);
    blake = await tx.person.create({
      data: { slug: BLAKE.slug, firstName: BLAKE.firstName, lastName: BLAKE.lastName, roles: ["DRIVER"], canonStatus: "INVENTED", notes: `Fictional. ${BLAKE.why} Birth date, hometown and ride are not decided.` },
    });
    await log.created("Person", blake);
    const fireball = await tx.person.findUnique({ where: { slug: "fireball-roberts" }, select: { id: true } });
    if (fireball) {
      const link = await tx.personLink.create({ data: { personAId: fireball.id, personBId: blake.id, type: "PARENT_OF", status: "APPROVED", source: "The administrator's decision of December 27, 2026 (fictional: Fireball Roberts had no son in reality)." } });
      await log.created("PersonLink", link);
    }
    const note = await tx.divergenceNote.create({
      data: {
        title: "Blake Roberts, Fireball Roberts's son, enters the Grand National Series in 1989",
        alternateOutcome: "Blake Roberts, a driver of big potential, races in the Grand National Series from 1989 and works his way up; Grand National success can earn him a Cup opportunity in the silly season.",
        realWorldOutcome: "No such driver: Fireball Roberts had a daughter, Pam.",
        status: "INVENTED", decision: "APPROVED", decidedAt: new Date(), decidedById: actor.id, decisionNote: "The administrator's own decision (December 27, 2026).",
        year: 1989, affectedYears: [1989, 1990, 1991], entityType: "Person", entityId: blake.id, rationale: BLAKE.why,
        consequences: "Enters every 1989 Grand National race; his team, car number and make are undecided. Later seasons keep him unless the silly season moves him.",
      },
    });
    await log.created("DivergenceNote", note);
    const noteLink = await tx.divergenceLink.create({ data: { noteId: note.id, personId: blake.id } });
    await log.created("DivergenceLink", noteLink);
    const rows = Object.entries(BLAKE.ratings).flatMap(([attribute, periods]) =>
      periods.map(([seasonFrom, value], i) => ({
        id: randomUUID(), subjectType: "DRIVER" as const, subjectId: blake.id, personId: blake.id, attribute, value, seasonFrom,
        seasonTo: i + 1 < periods.length ? periods[i + 1]![0] - 1 : null, basis: "ALTERNATE_HISTORY" as const,
        explanation: "The administrator's fictional driver: big potential, improving each season as he works his way up.", createdById: actor.id,
      })),
    );
    await tx.simRating.createMany({ data: rows });
    await log.createdMany("SimRating", rows);
  }, { reason: GN_REASON });
  void register;
}

/** Enter one season's Grand National lineups into races still open (no results, no entries). */
async function enterLineups(actor: { id: string }, seriesId: string, year: number, defs: RaceDef[], register: Register) {
  const excluded: Excluded[] = [];
  let entered = 0;
  let skipped = 0;
  await audited(actor, summaries.gnLineup(year), async (tx, log) => {
    await register.ensure(tx, log, defs.flatMap((r) => r.entries));
    const races = await tx.race.findMany({ where: { season: { seriesId, year } }, select: { id: true, name: true, date: true, notes: true, resultsState: true, track: { select: { name: true } }, _count: { select: { entries: true } } } });
    const rows = [];
    for (const r of defs) {
      const race = races.find((x) => x.date?.toISOString().slice(0, 10) === r.date && x.track.name === r.track);
      if (!race || race._count.entries || race.resultsState === "PUBLISHED") {
        skipped++;
        continue;
      }
      let order = 0;
      for (const [driver, teamName, carNumber, makeName] of r.entries) {
        const who = register.person(driver);
        const team = register.team(teamName);
        const why = exclusion(r.date, year, who, team);
        if (why) {
          excluded.push({ race: r.name, date: r.date, driver, team: teamName, carNumber, reason: why });
          continue;
        }
        if (!who) throw new Error(`${year} ${r.name}: no person for "${driver}"`);
        rows.push({ id: randomUUID(), raceId: race.id, driverId: who.id, teamId: team?.id ?? null, carNumber, manufacturerId: makeName ? (register.makes.get(slugify(makeName)) ?? null) : null, sortOrder: order++ });
      }
      if (r.entriesFrom) {
        const after = await tx.race.update({ where: { id: race.id }, data: { notes: [race.notes, `Entries copied from the ${r.entriesFrom} as a starting point.`].filter(Boolean).join(" ") } });
        await log.updated("Race", race, after);
      }
    }
    for (let i = 0; i < rows.length; i += 1000) {
      const chunk = rows.slice(i, i + 1000);
      await tx.raceEntry.createMany({ data: chunk });
      await log.createdMany("RaceEntry", chunk);
    }
    entered = rows.length;
    // The draft plan says where the lineups came from, and lists the seats left open.
    const plan = await tx.seasonPlan.findUnique({ where: { year } });
    if (plan?.status === "DRAFT") {
      const old = await tx.seasonPlanItem.findFirst({ where: { planId: plan.id, seriesId, title: "Grand National entries need research" } });
      if (old) {
        const after = await tx.seasonPlanItem.update({ where: { id: old.id }, data: { title: "Grand National lineups entered from the real fields", description: "Each race has the real field of the matching second-series race; races added in this universe have the season's regulars racing either side of the date. About half the cars have no team in the source and stay unknown. A starting point, not canon." } });
        await log.updated("SeasonPlanItem", old, after);
      }
      const blake = register.person("Blake Roberts");
      const items = [
        ...(year === BLAKE.firstSeason && blake ? [{ planId: plan.id, seriesId, kind: "CHANGE" as const, title: "Blake Roberts's first Grand National season", description: "The administrator's fictional driver enters every race. Decide his team, car number and make.", personId: blake.id }] : []),
        ...[...new Map(excluded.map((e) => [`${e.driver}|${e.team}`, e])).values()].map((e) => ({
          planId: plan.id, seriesId, kind: "CHANGE" as const, title: `Open seat: ${e.team ?? "unknown team"}${e.carNumber ? ` #${e.carNumber}` : ""} (Grand National)`,
          description: `The real field had ${e.driver} here; left out because ${e.reason}. The seat is not filled: decide who, if anyone, drives it.`,
          personId: register.person(e.driver)?.id, teamId: register.team(e.team)?.id,
        })),
      ];
      const count = await tx.seasonPlanItem.count({ where: { planId: plan.id } });
      for (const [i, data] of items.entries()) {
        const row = await tx.seasonPlanItem.create({ data: { ...data, sortOrder: count + i } });
        await log.created("SeasonPlanItem", row);
      }
    }
  }, { reason: GN_REASON, rebuildStats: async () => false });
  return { entered, excluded, skipped };
}

/**
 * A fictional driver's ride for one season: in each race still open, the
 * driver takes the car (whoever had it loses that entry) or, where the car is
 * not in the field, races it as an added entry. A fresh archive already has
 * the ride from the lineup file, so only the decision and plan items are added.
 */
async function setRide(actor: { id: string }, seriesId: string, year: number, ride: RideDef, register: Register) {
  let changed = 0;
  await audited(actor, summaries.ride(ride.driver, year), async (tx, log) => {
    await register.ensure(tx, log, [[ride.driver, ride.team, ride.carNumber, ride.make]]);
    const driver = register.person(ride.driver)!;
    const team = register.team(ride.team)!;
    const makeId = register.makes.get(slugify(ride.make)) ?? null;
    const races = await tx.race.findMany({
      where: { season: { seriesId, year }, resultsState: { not: "PUBLISHED" }, entries: { none: { finishPosition: { not: null } } } },
      select: { id: true, entries: { select: { id: true, driverId: true, teamId: true, carNumber: true, manufacturerId: true } } },
    });
    for (const race of races) {
      const mine = race.entries.find((e) => e.driverId === driver.id);
      if (!mine || (mine.teamId === team.id && mine.carNumber === ride.carNumber)) continue;
      const car = ride.secondCar ? undefined : race.entries.find((e) => e.teamId === team.id && e.carNumber === ride.carNumber && e.driverId !== driver.id);
      if (car) {
        // The driver takes the car; his own unassigned entry goes.
        const before = await tx.raceEntry.findUniqueOrThrow({ where: { id: car.id } });
        await tx.raceEntry.delete({ where: { id: mine.id } });
        await log.deleted("RaceEntry", mine);
        const after = await tx.raceEntry.update({ where: { id: car.id }, data: { driverId: driver.id } });
        await log.updated("RaceEntry", before, after);
      } else {
        const before = await tx.raceEntry.findUniqueOrThrow({ where: { id: mine.id } });
        const after = await tx.raceEntry.update({ where: { id: mine.id }, data: { teamId: team.id, carNumber: ride.carNumber, manufacturerId: makeId } });
        await log.updated("RaceEntry", before, after);
      }
      changed++;
    }
    const note = await tx.divergenceNote.create({
      data: {
        title: `${ride.driver} drives the ${ride.team} No. ${ride.carNumber} ${ride.make} in ${year}`,
        alternateOutcome: `${ride.driver} races the ${ride.team} No. ${ride.carNumber} in every ${year} Grand National race.`,
        realWorldOutcome: Object.keys(ride.displaced).length ? `The car was driven by ${Object.entries(ride.displaced).map(([d, n]) => `${d} (${n} of these races)`).join(" and ")}.` : null,
        status: "INVENTED", ...(ride.approved === false ? { decision: "PROPOSED" as const } : { decision: "APPROVED" as const, decidedAt: new Date(), decidedById: actor.id, decisionNote: ride.decision }),
        year, affectedYears: [year], rationale: ride.approved === false ? `${ride.why} ${ride.decision}` : ride.why,
        consequences: `${ride.secondCar ? `The team runs an extra car; nobody loses an entry.` : `${Object.keys(ride.displaced).join(" and ") || "Nobody"} lose${Object.keys(ride.displaced).length === 1 ? "s" : ""} those Grand National entries.`} Whether ${ride.driver} stays with the team after ${year} is decided in that offseason.`,
      },
    });
    await log.created("DivergenceNote", note);
    const link = await tx.divergenceLink.create({ data: { noteId: note.id, personId: driver.id, teamId: team.id } });
    await log.created("DivergenceLink", link);
    const plan = await tx.seasonPlan.findUnique({ where: { year } });
    if (plan?.status === "DRAFT") {
      const first = await tx.seasonPlanItem.findFirst({ where: { planId: plan.id, seriesId, personId: driver.id, title: { endsWith: "first Grand National season" } } });
      if (first) {
        const after = await tx.seasonPlanItem.update({ where: { id: first.id }, data: { description: `The administrator's fictional driver enters every race, in the ${ride.team} No. ${ride.carNumber} ${ride.make}.` } });
        await log.updated("SeasonPlanItem", first, after);
      }
      const items = [
        { planId: plan.id, seriesId, kind: "CHANGE" as const, title: `${ride.driver}: ${ride.team} No. ${ride.carNumber} ${ride.make}`, description: ride.why, personId: driver.id, teamId: team.id, divergenceNoteId: note.id },
        ...Object.entries(ride.displaced).map(([d, n]) => ({
          planId: plan.id, seriesId, kind: "CHANGE" as const, title: `${d} without the ${ride.team} No. ${ride.carNumber} (Grand National)`,
          description: `In reality ${d} drove this car in ${n} of the ${year} races; in this universe ${ride.driver} has it. Decide whether ${d} finds another Grand National ride.`,
          personId: register.person(d)?.id, teamId: team.id, divergenceNoteId: note.id,
        })),
      ];
      const count = await tx.seasonPlanItem.count({ where: { planId: plan.id } });
      for (const [i, data] of items.entries()) {
        const row = await tx.seasonPlanItem.create({ data: { ...data, sortOrder: count + i } });
        await log.created("SeasonPlanItem", row);
      }
    }
  }, { reason: GN_REASON, rebuildStats: async () => false });
  return changed;
}

/** Grand National drivers' starting ratings (gn-ratings.json); a value already on file is kept. */
async function enterGnRatings(actor: { id: string }) {
  const file = read<{ drivers: Record<string, Record<string, [number, number][] | string>> }>(`${DIR}/gn-ratings.json`);
  const people = new Map((await db.person.findMany({ select: { id: true, slug: true } })).map((p) => [p.slug, p.id]));
  const kept = new Set((await db.simRating.findMany({ where: { subjectType: "DRIVER" }, select: { subjectId: true, attribute: true } })).map((r) => `${r.subjectId}|${r.attribute}`));
  const rows: (Prisma.SimRatingCreateManyInput & { id: string })[] = [];
  for (const [slug, attrs] of Object.entries(file.drivers)) {
    const id = people.get(slug);
    if (!id) continue;
    for (const [attribute, periods] of Object.entries(attrs)) {
      if (typeof periods === "string" || kept.has(`${id}|${attribute}`)) continue;
      for (const [i, [seasonFrom, value]] of periods.entries())
        rows.push({
          id: randomUUID(), subjectType: "DRIVER" as const, subjectId: id, personId: id, attribute, value, seasonFrom,
          seasonTo: i + 1 < periods.length ? periods[i + 1]![0] - 1 : null, basis: "ESTIMATED" as const,
          explanation: attribute === "rawSpeed" ? "Real second-series finishes, put on the Cup scale through drivers rated in both" : "Real second-series starting positions, put on the Cup scale through drivers rated in both",
          createdById: actor.id,
        });
    }
  }
  await audited(actor, summaries.gnRatings, async (tx, log) => {
    await tx.simRating.createMany({ data: rows });
    await log.createdMany("SimRating", rows);
  }, { reason: GN_REASON });
  return rows.length;
}

/**
 * The 1992 values of gn-ratings.json, for an archive whose Grand National
 * ratings were entered before 1992 was added: a driver rated only by that step
 * gets the new period (the open one now ends in 1991); a driver with no rating
 * gets every period. A rating from anywhere else (Cup estimates, the
 * administrator's) is kept as it is.
 */
async function enterGnRatings1992(actor: { id: string }) {
  const file = read<{ drivers: Record<string, Record<string, [number, number][] | string>> }>(`${DIR}/gn-ratings.json`);
  const people = new Map((await db.person.findMany({ select: { id: true, slug: true } })).map((p) => [p.slug, p.id]));
  let n = 0;
  await audited(actor, summaries.gnRatings1992, async (tx, log) => {
    for (const [slug, attrs] of Object.entries(file.drivers)) {
      const id = people.get(slug);
      if (!id) continue;
      for (const [attribute, periods] of Object.entries(attrs)) {
        if (typeof periods === "string") continue;
        const have = await tx.simRating.findMany({ where: { subjectType: "DRIVER", subjectId: id, attribute }, orderBy: { seasonFrom: "asc" } });
        const ours = have.length > 0 && have.every((r) => r.basis === "ESTIMATED" && !!r.explanation?.startsWith("Real second-series"));
        const todo = have.length === 0 ? periods : ours ? periods.filter(([from]) => from >= 1992 && !have.some((r) => r.seasonFrom === from)) : [];
        if (!todo.length) continue;
        const open = have.find((r) => r.seasonTo === null);
        if (open && open.seasonFrom < todo[0]![0]) {
          const after = await tx.simRating.update({ where: { id: open.id }, data: { seasonTo: todo[0]![0] - 1 } });
          await log.updated("SimRating", open, after);
        }
        const rows = todo.map(([seasonFrom, value], i) => ({
          id: randomUUID(), subjectType: "DRIVER" as const, subjectId: id, personId: id, attribute, value, seasonFrom,
          seasonTo: i + 1 < todo.length ? todo[i + 1]![0] - 1 : null, basis: "ESTIMATED" as const,
          explanation: attribute === "rawSpeed" ? "Real second-series finishes, put on the Cup scale through drivers rated in both" : "Real second-series starting positions, put on the Cup scale through drivers rated in both",
          createdById: actor.id,
        }));
        await tx.simRating.createMany({ data: rows });
        await log.createdMany("SimRating", rows);
        n += rows.length;
      }
    }
  }, { reason: GN_REASON });
  return n;
}

/** Ratings for 1992 Cup drivers and teams with none on file (cup-ratings-1992.json); a value already on file is kept. */
async function enterCupRatings1992(actor: { id: string }) {
  type Group = Record<string, Record<string, [number, number][] | string | number>>;
  const file = read<{ drivers: Group; teams: Group }>(`${DIR}/cup-ratings-1992.json`);
  const people = new Map((await db.person.findMany({ select: { id: true, slug: true } })).map((p) => [p.slug, p.id]));
  const teams = new Map((await db.team.findMany({ select: { id: true, slug: true, name: true } })).flatMap((t) => [[slugify(t.name), t.id], [t.slug, t.id]] as const));
  const kept = new Set((await db.simRating.findMany({ select: { subjectId: true, attribute: true } })).map((r) => `${r.subjectId}|${r.attribute}`));
  const rows: (Prisma.SimRatingCreateManyInput & { id: string })[] = [];
  for (const [subjectType, group, ids] of [["DRIVER", file.drivers, people], ["TEAM", file.teams, teams]] as const) {
    for (const [slug, attrs] of Object.entries(group)) {
      const id = ids.get(slug);
      if (!id) continue;
      for (const [attribute, periods] of Object.entries(attrs)) {
        if (!Array.isArray(periods) || kept.has(`${id}|${attribute}`)) continue;
        for (const [i, [seasonFrom, value]] of periods.entries())
          rows.push({
            id: randomUUID(), subjectType, subjectId: id, ...(subjectType === "DRIVER" ? { personId: id } : { teamId: id }), attribute, value, seasonFrom,
            seasonTo: i + 1 < periods.length ? periods[i + 1]![0] - 1 : null, basis: "ESTIMATED" as const,
            explanation: "Estimated from the real 1992 Cup results (a newcomer with no rating on file), on the Cup scale through drivers and teams rated in both.",
            createdById: actor.id,
          });
      }
    }
  }
  await audited(actor, summaries.cupRatings1992, async (tx, log) => {
    await tx.simRating.createMany({ data: rows });
    await log.createdMany("SimRating", rows);
  }, { reason: REASON });
  return rows.length;
}

async function main() {
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  const cup = await db.series.findFirst({ where: { isPremier: true }, orderBy: { sortOrder: "asc" } });
  if (!admin || !cup) throw new Error("Needs an administrator and the premier series (npm run db:seed).");
  const actor = { id: admin.id };
  const done = new Set((await db.changeSet.findMany({ where: { summary: { in: [summaries.series, summaries.decisions, summaries.decisions1992, summaries.blake, summaries.gnRatings, summaries.gnRatings1992, summaries.cupRatings1992, ...YEARS.flatMap((y) => read<{ rides?: RideDef[] }>(`${DIR}/gn-${y}.json`).rides?.map((r) => summaries.ride(r.driver, y)) ?? []), ...YEARS.flatMap((y) => [summaries.cup(y), summaries.gn(y), summaries.weekends(y), summaries.plan(y), summaries.gnLineup(y)])] } }, select: { summary: true } })).map((c) => c.summary));
  const say = (s: string) => console.log(`${commit ? "" : "Would: "}${s}`);
  const report = read<Report>(`${DIR}/schedule-report.json`);
  const { tracks } = read<{ tracks: TrackDef[] }>("docs/canon/schedules/tracks.json");

  // 1. The series.
  let gn = await db.series.findUnique({ where: { slug: GRAND_NATIONAL_SLUG } });
  if (!gn && !done.has(summaries.series)) {
    say(`establish the ${GRAND_NATIONAL_NAME}`);
    if (commit)
      gn = await audited(actor, summaries.series, async (tx, log) => {
        const row = await tx.series.create({ data: { slug: GRAND_NATIONAL_SLUG, name: GRAND_NATIONAL_NAME, shortName: "Grand National", isPremier: false, sortOrder: 1, description: "NASCAR's second national series from 1987: a separate championship, run on Saturdays and mostly on short tracks." } });
        await log.created("Series", row);
        return row;
      }, { reason: REASON });
  }

  // 2. The decisions behind the expansion (requested ones approved, the rest proposed).
  const decisions = new Map<string, string>();
  const TWS = "Texas World Speedway joins the Cup schedule, 1987–1991";
  if (!done.has(summaries.decisions)) {
    say("record the expansion decisions and research tasks");
    if (commit)
      await audited(actor, summaries.decisions, async (tx, log) => {
        const now = new Date();
        const requested = { decision: "APPROVED" as const, decidedAt: now, decidedById: admin.id, decisionNote: "Required by the administrator's 1987–1991 expansion request of December 26, 2026." };
        const notes = [
          { title: TWS, alternateOutcome: "A 400-mile Cup race at Texas World Speedway (College Station) on the last Sunday of July in each season, with a Grand National race the Saturday before.", realWorldOutcome: "Texas World Speedway held no Cup race after 1981.", status: "INVENTED" as const, consequences: "The summer Talladega race moves to the first Sunday of August so the two never meet.", ...requested },
          { title: "The NASCAR Grand National Series, 1987–1991", alternateOutcome: "A separate national series with its own 26-race championship, run on Saturdays, mostly on short tracks.", realWorldOutcome: "The real second series was the NASCAR Busch Grand National Series.", status: "ALTERED" as const, consequences: "Drivers may run both series with separate entries; their records never combine.", ...requested },
          { title: "Summer Talladega race moved to early August, 1987–1991", alternateOutcome: "The Talladega 500 runs on the first Sunday of August.", realWorldOutcome: "It ran in late July, on the Texas World weekend.", status: "ALTERED" as const, decision: "PROPOSED" as const },
          { title: "Cup points races held on Sundays, 1987–1991", alternateOutcome: "Saturday night and Monday points races are listed on the Sunday of their weekend, leaving Saturdays to the Grand National Series.", realWorldOutcome: "Several Cup races ran on Saturdays (Daytona in July, Bristol in August) or were postponed to Mondays.", status: "ALTERED" as const, decision: "PROPOSED" as const },
          { title: "Grand National schedules, 1987–1991", alternateOutcome: "Each schedule follows that year's real second-series calendar on the venues on file, moved to Saturdays, filled to 26 races on Cup weekends and short tracks.", realWorldOutcome: "The real calendars ran 27–31 races, including venues not yet researched here.", status: "ALTERED" as const, decision: "PROPOSED" as const },
        ];
        for (const n of notes) {
          const row = await tx.divergenceNote.create({ data: { ...n, year: 1987, affectedYears: YEARS, rationale: "1987–1991 expansion." } });
          await log.created("DivergenceNote", row);
          decisions.set(n.title, row.id);
        }
        const research = [
          ...YEARS.filter((y) => y > 1987).map((y) => ({ kind: "SOURCE" as const, title: `${y} NASCAR Busch Series`, publisher: "Wikipedia", url: `https://en.wikipedia.org/wiki/${y}_NASCAR_Busch_Series`, supports: `The real ${y} second-series calendar, top-ten finishers and standings: research only, not canon.`, confidence: "SINGLE_SOURCE" as const, seasonYear: y })),
          { kind: "NOTE" as const, title: "R-GN-1987: the real 1987 second-series calendar", supports: "No source on file. The 1987 Grand National schedule is the 1988 pattern moved back a year with neutral race names until a calendar is researched.", confidence: "UNVERIFIED" as const, seasonYear: 1987 },
          ...report.researchTasks.filter((t) => t.realSeasons).map((t) => ({ kind: "NOTE" as const, title: `Track data needed: ${t.venue}`, supports: `The real second-series calendar raced here in ${t.realSeasons!.join(", ")}. ${t.task} Until then it is left off the Grand National schedule.`, confidence: "UNVERIFIED" as const, seasonYear: t.realSeasons![0] ?? null })),
        ];
        for (const r of research) {
          const row = await tx.researchReference.create({ data: { ...r, createdById: admin.id } });
          await log.created("ResearchReference", row);
        }
      }, { reason: REASON });
  }
  // 2b. 1992 joins the expansion: the same decisions cover it, with its sources, research tasks and open seats.
  if (!done.has(summaries.decisions1992) && YEARS.includes(1992)) {
    say("extend the expansion decisions to 1992 and record its sources and open seats");
    if (commit)
      await audited(actor, summaries.decisions1992, async (tx, log) => {
        for (const n of await tx.divergenceNote.findMany({ where: { affectedYears: { has: 1987 }, title: { contains: "1987–1991" } } })) {
          if (n.affectedYears.includes(1992)) continue;
          const after = await tx.divergenceNote.update({ where: { id: n.id }, data: { affectedYears: [...n.affectedYears, 1992] } });
          await log.updated("DivergenceNote", n, after);
        }
        const dropped = report.years["1992"]?.dropped ?? [];
        const research = [
          { kind: "SOURCE" as const, title: "1992 NASCAR Busch Series", publisher: "Wikipedia", url: "https://en.wikipedia.org/wiki/1992_NASCAR_Busch_Series", supports: "The real 1992 second-series calendar, top-ten finishers and standings: research only, not canon.", confidence: "SINGLE_SOURCE" as const, seasonYear: 1992 },
          { kind: "SOURCE" as const, title: "DriverAverages.com 1992 race results", publisher: "DriverAverages.com", url: "https://www.driveraverages.com/nascar/year.php?yr_id=1992", supports: "The real 1992 Cup and second-series fields (drivers, teams, numbers, makes), used as the 1992 starting lineups: research only, not canon.", confidence: "SINGLE_SOURCE" as const, seasonYear: 1992 },
          ...(dropped.length ? [{ kind: "NOTE" as const, title: "1992 Grand National races left off the schedule", supports: dropped.map((d) => `${d.race} (${d.track}): ${d.why ?? "venue not in the verified track register"}`).join("; ") + ".", confidence: "UNVERIFIED" as const, seasonYear: 1992 }] : []),
        ];
        for (const r of research) {
          const row = await tx.researchReference.create({ data: { ...r, createdById: admin.id } });
          await log.created("ResearchReference", row);
        }
        for (const o of OPEN_SEATS.filter((x) => YEARS.includes(x.year))) {
          const team = await tx.team.findFirst({ where: { slug: slugify(o.team) }, select: { id: true } });
          const note = await tx.divergenceNote.create({
            data: {
              title: o.title,
              alternateOutcome: `The ${o.team} No. ${o.carNumber} ${o.make} is entered in the ${o.year} Cup races with no driver; the administrator chooses one in the silly season.`,
              realWorldOutcome: o.realWorld, status: "ALTERED", decision: "APPROVED", decidedAt: new Date(), decidedById: admin.id, decisionNote: o.decision,
              year: o.year, affectedYears: [o.year], rationale: o.decision,
              consequences: `Until a driver is seated the simulator leaves the car out, and approved results record it as did not start. It is not entered in ${o.skip.join(" or ")}, which a driver earns.`,
            },
          });
          await log.created("DivergenceNote", note);
          if (team) {
            const link = await tx.divergenceLink.create({ data: { noteId: note.id, teamId: team.id } });
            await log.created("DivergenceLink", link);
          }
        }
      }, { reason: REASON });
  }
  if (commit) for (const n of await db.divergenceNote.findMany({ where: { affectedYears: { has: 1987 }, title: { contains: "1987–1991" } }, select: { id: true, title: true } })) decisions.set(n.title, n.id);
  const decisionFor = (r: RaceDef) => (r.track === "Texas World Speedway" ? decisions.get(TWS) ?? null : r.alternateHistory ? decisions.get("Grand National schedules, 1987–1991") ?? null : moved(r) ? decisions.get(r.track.startsWith("Talladega") ? "Summer Talladega race moved to early August, 1987–1991" : "Cup points races held on Sundays, 1987–1991") ?? null : null);

  // 3. The seasons, year by year.
  const register = new Register();
  await register.load();
  if (!done.has(summaries.blake)) {
    say("create Blake Roberts (fictional), Fireball Roberts's son");
    if (commit) {
      await createBlake(actor, register);
      await register.load();
    }
  }
  const existing = async (seriesId: string, year: number) => db.season.findUnique({ where: { seriesId_year: { seriesId, year } }, select: { id: true, isLocked: true, _count: { select: { races: true } } } });
  for (const year of YEARS) {
    const cupDef = read<{ races: RaceDef[] }>(`${DIR}/cup-${year}.json`).races;
    const gnDef = read<{ races: RaceDef[] }>(`${DIR}/gn-${year}.json`).races;
    const prev = await db.season.findUnique({ where: { seriesId_year: { seriesId: cup.id, year: year - 1 } }, select: { driverPointsSystemId: true, ownerPointsSystemId: true } });
    const points = { driver: prev?.driverPointsSystemId ?? null, owner: prev?.ownerPointsSystemId ?? null };
    let excluded: Excluded[] = [];

    const c = await existing(cup.id, year);
    if (done.has(summaries.cup(year))) console.log(`✓ ${year} Cup schedule already entered`);
    else if (c?.isLocked || c?._count.races) console.log(`! ${year} Cup season already has races or is locked: left alone (Texas World and the date moves NOT applied; review in the admin)`);
    else {
      say(`enter ${year} Cup: ${cupDef.filter((r) => !r.exhibition).length} points races, ${cupDef.filter((r) => r.exhibition).length} exhibitions`);
      if (commit) excluded = await enterSeason(actor, summaries.cup(year), cup.id, year, cupDef, tracks, register, points, decisionFor);
      if (excluded.length) console.log(`  ${excluded.length} real entries left out: ${[...new Set(excluded.map((e) => `${e.driver} (${e.reason})`))].join("; ")}`);
    }

    if (gn) {
      const g = await existing(gn.id, year);
      if (done.has(summaries.gn(year))) console.log(`✓ ${year} Grand National schedule already entered`);
      else if (g?.isLocked || g?._count.races) console.log(`! ${year} Grand National season already has races or is locked: left alone`);
      else {
        say(`enter ${year} Grand National: ${gnDef.length} races`);
        const cupNow = await db.season.findUnique({ where: { seriesId_year: { seriesId: cup.id, year } }, select: { driverPointsSystemId: true, ownerPointsSystemId: true } });
        // Entries go in through the lineup step below, so a fresh archive and one entered before it end the same.
        if (commit) await enterSeason(actor, summaries.gn(year), gn.id, year, gnDef.map((r) => ({ ...r, entries: [], entriesFrom: undefined })), tracks, register, { driver: cupNow?.driverPointsSystemId ?? points.driver, owner: cupNow?.ownerPointsSystemId ?? points.owner }, decisionFor);
      }

      // Shared weekends: a Grand National Saturday before a Cup Sunday at the same track.
      if (commit && !done.has(summaries.weekends(year))) {
        const races = await db.race.findMany({ where: { season: { year, seriesId: { in: [cup.id, gn.id] } }, weekendId: null }, select: { id: true, date: true, trackId: true, season: { select: { seriesId: true } }, track: { select: { slug: true } } } });
        const pairs = races
          .filter((r) => r.season.seriesId === gn!.id && r.date)
          .flatMap((g) => {
            const sunday = new Date(g.date!.getTime() + 86_400_000);
            const c = races.find((r) => r.season.seriesId === cup.id && r.trackId === g.trackId && r.date?.getTime() === sunday.getTime());
            return c ? [{ g, c }] : [];
          });
        if (pairs.length)
          await audited(actor, summaries.weekends(year), async (tx, log) => {
            for (const { g, c } of pairs) {
              const w = await tx.raceWeekend.create({ data: { slug: `${year}-${g.track.slug}-${g.date!.toISOString().slice(5, 10)}`, trackId: g.trackId, startDate: g.date!, notes: "Grand National on Saturday, Cup on Sunday: two separate races." } });
              await log.created("RaceWeekend", w);
              for (const id of [g.id, c.id]) {
                const before = await tx.race.findUniqueOrThrow({ where: { id } });
                const after = await tx.race.update({ where: { id }, data: { weekendId: w.id } });
                await log.updated("Race", before, after);
              }
            }
          }, { reason: REASON, rebuildStats: async () => false });
        console.log(`  ${pairs.length} shared weekends`);
      }

    }

    // 4. A draft plan: what the schedule implies, nothing decided.
    if (!done.has(summaries.plan(year))) {
      say(`draft the ${year} plan`);
      if (commit)
        await audited(actor, summaries.plan(year), async (tx, log) => {
          let plan = await tx.seasonPlan.findUnique({ where: { year } });
          if (plan && plan.status !== "DRAFT") return; // approved canon is never touched
          if (!plan) {
            plan = await tx.seasonPlan.create({ data: { year, plannedRaceCount: cupDef.filter((r) => !r.exhibition).length, summary: `Cup with Texas World Speedway in late July; the ${year} Grand National championship runs alongside.`, notes: "Drafted by the 1987–1991 expansion. Champions, storylines and lineups are for the administrator to decide." } });
            await log.created("SeasonPlan", plan);
          }
          const tws = cupDef.find((r) => r.track === "Texas World Speedway");
          const twsRace = tws && (await tx.race.findFirst({ where: { season: { year, seriesId: cup.id }, name: tws.name }, select: { id: true, trackId: true } }));
          const items: Parameters<typeof tx.seasonPlanItem.create>[0]["data"][] = [
            { planId: plan.id, kind: "EVENT", title: `Texas World Speedway, ${tws?.date ?? "late July"}`, description: "The universe's own Cup race (approved decision). Entries are copied from the Pocono race before it as a starting point.", raceId: twsRace?.id, trackId: twsRace?.trackId, divergenceNoteId: decisions.get(TWS) },
            ...(gn ? [
              { planId: plan.id, seriesId: gn.id, kind: "EVENT" as const, title: `${year} Grand National championship`, description: "26 races. Champion, contenders and entries are undecided: plan the participating drivers, teams and makes, and which Cup drivers also run here (each with a separate entry, team and number)." },
              { planId: plan.id, seriesId: gn.id, kind: "CHANGE" as const, title: "Grand National entries need research", description: "No entry lists are entered. The real second-series top finishers are on file as research only (docs/canon/expansion-1987-1991/real-busch-grand-national.json)." },
            ] : []),
            ...OPEN_SEATS.filter((o) => o.year === year).map((o) => ({
              planId: plan.id, kind: "CHANGE" as const, title: `Open seat: ${o.team} #${o.carNumber}`,
              description: `${o.decision} The car is entered in every ${year} points race${o.skip.length ? ` (not in ${o.skip.join(" or ")})` : ""} with no driver. Fill it in the Silly Season with a "Driver takes a seat" change (team ${o.team}, car ${o.carNumber}); until then the simulator leaves it out.`,
              teamId: register.team(o.team)?.id,
            })),
            ...[...new Map(excluded.map((e) => [`${e.driver}|${e.team}`, e])).values()].map((e) => ({
              planId: plan.id, kind: "CHANGE" as const, title: `Open seat: ${e.team ?? "unknown team"}${e.carNumber ? ` #${e.carNumber}` : ""}`,
              description: `The real lineup had ${e.driver} here; left out because ${e.reason}. The seat is not filled: decide who, if anyone, drives it.`,
              personId: register.person(e.driver)?.id, teamId: register.team(e.team)?.id,
            })),
          ];
          const count = await tx.seasonPlanItem.count({ where: { planId: plan.id } });
          for (const [i, data] of items.entries()) {
            const row = await tx.seasonPlanItem.create({ data: { ...data, sortOrder: count + i } });
            await log.created("SeasonPlanItem", row);
          }
        }, { reason: REASON });
    }

    // 5. Grand National lineups and decided rides, once the plan exists for their notes.
    if (gn) {
      // Lineups: the real fields, and the administrator's fictional drivers.
      if (done.has(summaries.gnLineup(year))) console.log(`✓ ${year} Grand National lineups already entered`);
      else if (!commit) say(`enter the ${year} Grand National lineups: ${gnDef.reduce((n, r) => n + r.entries.length, 0)} entries`);
      else if (done.has(summaries.gn(year)) || (await db.changeSet.count({ where: { summary: summaries.gn(year) } }))) {
        const out = await enterLineups(actor, gn.id, year, gnDef, register);
        console.log(`  ${out.entered} Grand National entries${out.excluded.length ? `; left out: ${[...new Set(out.excluded.map((e) => `${e.driver} (${e.reason})`))].join("; ")}` : ""}${out.skipped ? `; ${out.skipped} races skipped (results or entries already there)` : ""}`);
      }

      // Rides decided for fictional drivers: the car changes hands in races still open.
      for (const ride of read<{ rides?: RideDef[] }>(`${DIR}/gn-${year}.json`).rides ?? []) {
        if (done.has(summaries.ride(ride.driver, year))) console.log(`✓ ${ride.driver}'s ${year} ride already set`);
        else if (!commit) say(`give ${ride.driver} the ${ride.team} No. ${ride.carNumber} for ${year}`);
        else console.log(`  ${ride.driver}: ${ride.team} No. ${ride.carNumber} in ${await setRide(actor, gn.id, year, ride, register)} races`);
      }
    }
  }
  if (!done.has(summaries.gnRatings)) {
    say("enter Grand National starting ratings");
    if (commit) console.log(`  ${await enterGnRatings(actor)} Grand National ratings`);
  }
  if (!done.has(summaries.gnRatings1992) && YEARS.includes(1992)) {
    say("enter the 1992 Grand National ratings");
    if (commit) console.log(`  ${await enterGnRatings1992(actor)} Grand National ratings for 1992`);
  }
  if (!done.has(summaries.cupRatings1992) && YEARS.includes(1992)) {
    say("enter ratings for the 1992 Cup newcomers");
    if (commit) console.log(`  ${await enterCupRatings1992(actor)} ratings for 1992 Cup newcomers`);
  }
  if (!commit) console.log("Run with --commit to enter them.");
}

if (process.argv[1]?.endsWith("expansion-1987-1991-enter.ts"))
  main()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => db.$disconnect());
