/**
 * Enter the 1949–1991 schedules and lineups (docs/canon/schedules): seasons,
 * races, and each race's real entry list, with any tracks, drivers, teams and
 * makes they need. No results; nothing published, approved or locked. The
 * entries are UNREVIEWED: a default the silly season can change, not canon.
 *
 *   npx tsx --conditions=react-server scripts/schedules-enter.ts            # say what would be entered
 *   npx tsx --conditions=react-server scripts/schedules-enter.ts --commit   # enter
 *
 * Runs on every production deploy, so it never touches work already there:
 * - a season that already has races is left alone;
 * - a season whose schedule was entered before is never entered again, even
 *   if an administrator has since changed or deleted it;
 * - existing tracks, layouts, people, teams and makes are reused, never edited.
 *
 * Each season is one audited change set (all of it or nothing).
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { db, type Tx } from "@/lib/db";
import { audited, type ChangeLog } from "@/domain/audit";
import { slugify } from "@/lib/slug";
import type { TrackShape, TrackSurface } from "@/generated/prisma/enums";

const DIR = "docs/canon/schedules";
const FIRST = 1949;
const LAST = 1991;

interface LayoutDef { name: string; miles: number | null; surface: TrackSurface; shape: TrackShape; from: number | null; to: number | null }
interface TrackDef { name: string; city: string; state: string; country: string; layouts: LayoutDef[] }
/** Driver, team, car number, make. */
type EntryDef = [string, string | null, string | null, string | null];
interface RaceDef { name: string; date: string; track: string; layout: string; laps: number; miles: number | null; purse: number; purseSource: "RECORDED" | "ESTIMATED"; exhibition?: true; entries: EntryDef[] }

const read = <T,>(file: string) => JSON.parse(readFileSync(`${DIR}/${file}`, "utf8")) as T;
const commit = process.argv.includes("--commit");
const REASON = "Schedules and real lineups for 1949–1991, requested by the administrator on December 21, 2026";
const summaryOf = (year: number) => `Entered the ${year} schedule and lineups`;

/** "Ebenezer "Slick" Smith Jr." and "Jim Clark (Texas)" into the fields of a Person. */
function personName(name: string) {
  const place = /\s*\(([^)]+)\)$/.exec(name);
  let rest = place ? name.slice(0, place.index) : name;
  const nick = /\s"([^"]+)"/.exec(rest);
  if (nick) rest = rest.replace(nick[0], "");
  const suffix = /,?\s(Jr\.?|Sr\.?|II|III|IV)$/.exec(rest);
  if (suffix) rest = rest.slice(0, suffix.index);
  const words = rest.trim().split(/\s+/);
  const particle = words.findIndex((w, i) => i > 0 && /^(Van|Von|De|Del|La|Le|St\.?)$/i.test(w));
  const at = particle > 0 ? particle : words.length - 1;
  return {
    firstName: words.slice(0, at).join(" ") || words[at]!,
    lastName: words.slice(at).join(" "),
    suffix: suffix ? suffix[1]!.replace(/^(Jr|Sr)$/, "$1.") : null,
    nickname: nick?.[1] ?? null,
    notes: place ? `Listed as "${name}" to tell this driver from another of the same name.` : null,
  };
}

/** Existing records by slug, plus the ones created on the way. */
class Register {
  readonly people = new Map<string, string>();
  readonly teams = new Map<string, string>();
  readonly makes = new Map<string, string>();
  async load() {
    for (const p of await db.person.findMany({ select: { id: true, slug: true } })) this.people.set(p.slug, p.id);
    for (const t of await db.team.findMany({ select: { id: true, slug: true, name: true } })) this.teams.set(t.slug, t.id).set(slugify(t.name), t.id);
    for (const m of await db.manufacturer.findMany({ select: { id: true, slug: true, name: true } })) this.makes.set(m.slug, m.id).set(slugify(m.name), m.id);
  }
  /** Create whatever this season's entries name that is not on file. */
  async ensure(tx: Tx, log: ChangeLog, entries: EntryDef[]) {
    const missing = (map: Map<string, string>, names: (string | null)[]) => {
      const out = new Map<string, { id: string; slug: string; name: string }>();
      for (const name of names) {
        const slug = name && slugify(name);
        if (name && slug && !map.has(slug)) out.set(slug, { id: randomUUID(), slug, name });
      }
      return [...out.values()];
    };
    const people = missing(this.people, entries.map((e) => e[0])).map(({ id, slug, name }) => ({ id, slug, ...personName(name), roles: ["DRIVER" as const], canonStatus: "HISTORICAL" as const }));
    const teams = missing(this.teams, entries.map((e) => e[1])).map((t) => ({ ...t, canonStatus: "HISTORICAL" as const }));
    const makes = missing(this.makes, entries.map((e) => e[3]));
    if (people.length) await tx.person.createMany({ data: people });
    if (teams.length) await tx.team.createMany({ data: teams });
    if (makes.length) await tx.manufacturer.createMany({ data: makes });
    await log.createdMany("Person", people);
    await log.createdMany("Team", teams);
    await log.createdMany("Manufacturer", makes);
    return { people, teams, makes };
  }
  /** Remember what a committed season created. */
  remember(created: Awaited<ReturnType<Register["ensure"]>>) {
    for (const p of created.people) this.people.set(p.slug, p.id);
    for (const t of created.teams) this.teams.set(t.slug, t.id);
    for (const m of created.makes) this.makes.set(m.slug, m.id);
  }
}

/** Find or create the track and layout a race runs on. */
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
    layout = await tx.trackLayout.create({
      data: { trackId: track.id, name: layoutDef.name, lengthMiles: layoutDef.miles, surface: layoutDef.surface, shape: layoutDef.shape, validFrom: layoutDef.from, validTo: layoutDef.to },
    });
    await log.created("TrackLayout", layout);
  }
  return { trackId: track.id, layoutId: layout.id };
}

async function enterSeason(actor: { id: string }, seriesId: string, tracks: TrackDef[], register: Register, year: number, races: RaceDef[]) {
  const created = await audited(
    actor,
    summaryOf(year),
    async (tx, log) => {
      let season = await tx.season.findUnique({ where: { seriesId_year: { seriesId, year } } });
      if (!season) {
        // Only 1949 has an approved points system (decision D1).
        const points = year === 1949 ? await tx.pointsSystem.findUnique({ where: { slug: "nascar-rewritten-points" } }) : null;
        season = await tx.season.create({
          data: { seriesId, year, scheduledRaceCount: races.filter((r) => !r.exhibition).length, driverPointsSystemId: points?.id, ownerPointsSystemId: points?.id },
        });
        await log.created("Season", season);
      }
      const made = await register.ensure(tx, log, races.flatMap((r) => r.entries));
      const id = (map: Map<string, string>, rows: { id: string; slug: string }[]) => {
        const fresh = new Map(rows.map((r) => [r.slug, r.id]));
        return (name: string | null) => (name ? (map.get(slugify(name)) ?? fresh.get(slugify(name)) ?? null) : null);
      };
      const person = id(register.people, made.people);
      const team = id(register.teams, made.teams);
      const make = id(register.makes, made.makes);

      const venues = new Map<string, Awaited<ReturnType<typeof layoutFor>>>();
      const slugs = new Set<string>();
      let round = 0;
      const entries = [];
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
            seasonId: season.id,
            sequence: i + 1,
            round: counts ? ++round : null,
            slug,
            name: r.name,
            date: new Date(`${r.date}T00:00:00Z`),
            ...venues.get(key)!,
            type: counts ? "POINTS" : "EXHIBITION",
            countsForPoints: counts,
            countsForWins: counts,
            countsForStats: counts,
            scheduledLaps: r.laps,
            scheduledDistanceMiles: r.miles,
            totalPurse: r.purse,
            notes: r.purseSource === "ESTIMATED" ? "The purse is an estimate, not a recorded figure." : null,
          },
        });
        await log.created("Race", race);
        for (const [n, [driver, teamName, carNumber, makeName]] of r.entries.entries()) {
          const driverId = person(driver);
          if (!driverId) throw new Error(`${year} ${r.name}: no person for "${driver}"`);
          entries.push({ id: randomUUID(), raceId: race.id, driverId, teamId: team(teamName), carNumber, manufacturerId: make(makeName), sortOrder: n });
        }
      }
      for (let i = 0; i < entries.length; i += 1000) {
        const rows = entries.slice(i, i + 1000);
        await tx.raceEntry.createMany({ data: rows });
        await log.createdMany("RaceEntry", rows);
      }
      return made;
    },
    // No results, so no statistics to rebuild; the option allows a long transaction.
    { reason: REASON, rebuildStats: async () => false },
  );
  register.remember(created);
}

async function main() {
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  const series = await db.series.findFirst({ where: { isPremier: true }, orderBy: { sortOrder: "asc" } });
  if (!admin || !series) throw new Error("Needs an administrator and the premier series (npm run db:seed).");
  const years = Array.from({ length: LAST - FIRST + 1 }, (_, i) => FIRST + i).filter((y) => existsSync(`${DIR}/${y}.json`));
  const entered = new Set((await db.changeSet.findMany({ where: { summary: { in: years.map(summaryOf) } }, select: { summary: true } })).map((c) => c.summary));
  const existing = new Map((await db.season.findMany({ where: { seriesId: series.id }, select: { year: true, isLocked: true, _count: { select: { races: true } } } })).map((s) => [s.year, s]));
  const todo = years.filter((y) => !entered.has(summaryOf(y)) && !existing.get(y)?.isLocked && !existing.get(y)?._count.races);
  if (!todo.length) return console.log("✓ Season schedules already entered");

  const { tracks } = read<{ tracks: TrackDef[] }>("tracks.json");
  const register = new Register();
  await register.load();
  for (const year of todo) {
    const { races } = read<{ races: RaceDef[] }>(`${year}.json`);
    if (commit) await enterSeason({ id: admin.id }, series.id, tracks, register, year, races);
    console.log(`${commit ? "Entered" : "Would enter"} ${year}: ${races.filter((r) => !r.exhibition).length} points races, ${races.filter((r) => r.exhibition).length} exhibitions, ${races.reduce((n, r) => n + r.entries.length, 0)} entries`);
  }
  if (!commit) console.log("Run with --commit to enter them.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
