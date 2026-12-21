/**
 * Enter the 1949–1991 race schedules (docs/canon/schedules/schedules.json):
 * seasons, races and any tracks they need. Schedules only: no entries, no
 * results, nothing published, approved or locked.
 *
 *   npx tsx --conditions=react-server scripts/schedules-enter.ts            # say what would be entered
 *   npx tsx --conditions=react-server scripts/schedules-enter.ts --commit   # enter
 *
 * Runs on every production deploy, so it never touches work already there:
 * - a season that already has races is left alone;
 * - a season whose schedule was entered before is never entered again, even
 *   if an administrator has since changed or deleted it;
 * - existing tracks and layouts are reused, never edited.
 *
 * Each season is one audited change set (all of it or nothing).
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { db, type Tx } from "@/lib/db";
import { audited, type ChangeLog } from "@/domain/audit";
import { slugify } from "@/lib/slug";
import type { TrackShape, TrackSurface } from "@/generated/prisma/enums";

interface LayoutDef { name: string; miles: number | null; surface: TrackSurface; shape: TrackShape; from: number | null; to: number | null }
interface TrackDef { name: string; city: string; state: string; country: string; layouts: LayoutDef[] }
interface RaceDef { name: string; date: string; track: string; layout: string; laps: number; miles: number | null; purse: number; purseSource: "RECORDED" | "ESTIMATED"; exhibition?: true; notes?: string }
interface Schedules { tracks: TrackDef[]; seasons: { year: number; races: RaceDef[] }[] }

const data = JSON.parse(readFileSync("docs/canon/schedules/schedules.json", "utf8")) as Schedules;
const commit = process.argv.includes("--commit");
const REASON = "Schedules for 1949–1991, requested by the administrator on December 21, 2026";
const summaryOf = (year: number) => `Entered the ${year} schedule`;

/** Find or create the track and layout a race runs on. */
async function layoutFor(tx: Tx, log: ChangeLog, trackName: string, layoutName: string) {
  const def = data.tracks.find((t) => t.name === trackName);
  const layoutDef = def?.layouts.find((l) => l.name === layoutName);
  if (!def || !layoutDef) throw new Error(`schedules.json: no track "${trackName}" with layout "${layoutName}"`);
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

async function enterSeason(actor: { id: string }, seriesId: string, year: number, races: RaceDef[]) {
  await audited(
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
      const venues = new Map<string, Awaited<ReturnType<typeof layoutFor>>>();
      const slugs = new Set<string>();
      let round = 0;
      for (const [i, r] of races.entries()) {
        const key = `${r.track}|${r.layout}`;
        if (!venues.has(key)) venues.set(key, await layoutFor(tx, log, r.track, r.layout));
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
            notes: [r.notes, r.purseSource === "ESTIMATED" ? "The purse is an estimate, not a recorded figure." : null].filter(Boolean).join(" ") || null,
          },
        });
        await log.created("Race", race);
      }
    },
    // No results, so no statistics to rebuild; the option allows a long transaction.
    { reason: REASON, rebuildStats: async () => false },
  );
}

async function main() {
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  const series = await db.series.findFirst({ where: { isPremier: true }, orderBy: { sortOrder: "asc" } });
  if (!admin || !series) throw new Error("Needs an administrator and the premier series (npm run db:seed).");
  const entered = new Set((await db.changeSet.findMany({ where: { summary: { in: data.seasons.map((s) => summaryOf(s.year)) } }, select: { summary: true } })).map((c) => c.summary));
  const existing = new Map((await db.season.findMany({ where: { seriesId: series.id }, select: { year: true, isLocked: true, _count: { select: { races: true } } } })).map((s) => [s.year, s]));

  let count = 0;
  for (const { year, races } of data.seasons) {
    const season = existing.get(year);
    if (entered.has(summaryOf(year)) || season?.isLocked || season?._count.races) continue;
    if (commit) await enterSeason({ id: admin.id }, series.id, year, races);
    console.log(`${commit ? "Entered" : "Would enter"} ${year}: ${races.filter((r) => !r.exhibition).length} points races, ${races.filter((r) => r.exhibition).length} exhibitions`);
    count++;
  }
  console.log(count ? `${count} season schedule(s) ${commit ? "entered" : "to enter (run with --commit)"}` : "✓ Season schedules already entered");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
