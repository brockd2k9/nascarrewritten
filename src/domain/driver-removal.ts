import "server-only";
import { db, type Tx } from "@/lib/db";
import { displayName } from "@/lib/format";
import { DomainError } from "@/lib/validation/form";
import { analyzeOneRace } from "@/stats/db";
import { audited, type Actor } from "./audit";
import type { RideFollowUp } from "./season-rides";
import { assertSeasonWritable } from "./seasons";

/**
 * Take a driver out of a race, or of every race of a season, as if they had
 * not been there (the owner's request, 2026-12-24). In a race with a result the
 * cars behind move up a place, in the finish and on the grid, and take
 * the prize of their new place. Laps the driver led are nobody's: who would have led
 * them is not known. The driver's own page and other seasons are not touched.
 */
export async function removeDriver(actor: Actor, where: { seasonId: string } | { raceId: string }, personId: string, reason: string | null): Promise<RideFollowUp> {
  const [person, first] = await Promise.all([
    db.person.findUnique({ where: { id: personId } }),
    db.race.findFirst({ where: "raceId" in where ? { id: where.raceId } : where, select: { seasonId: true, name: true, season: { select: { year: true } } } }),
  ]);
  if (!person || !first) throw new DomainError("That driver or race no longer exists. Reload the page.");
  const name = displayName(person);
  const what = "raceId" in where ? `the ${first.season.year} ${first.name}` : `the ${first.season.year} season`;
  let published: string[] = [];
  return audited(
    actor,
    `Removed ${name} from ${what}`,
    async (tx, log) => {
      await assertSeasonWritable(tx, first.seasonId);
      const inRaces = "raceId" in where ? { raceId: where.raceId } : { race: { seasonId: where.seasonId } };
      const mine = await tx.raceEntry.findMany({ where: { ...inRaces, driverId: personId } });
      const relief = await tx.reliefDriver.findMany({ where: { personId, entry: inRaces } });
      const replaced = await tx.raceEntry.findMany({ where: { ...inRaces, substituteForId: personId, NOT: { driverId: personId } } });
      if (!mine.length && !relief.length && !replaced.length) throw new DomainError(`${name} is not in ${what}. Reload the page.`);
      const raceIds = [...new Set(mine.map((e) => e.raceId))];
      const races = await tx.race.findMany({ where: { id: { in: raceIds } } });
      published = races.filter((r) => r.resultsState === "PUBLISHED").map((r) => r.id);
      if (published.length && !reason) throw new DomainError("Some of these races have published results. Give a reason.", { _reason: ["Say why, e.g. did not race"] });

      for (const r of relief) await log.deleted("ReliefDriver", r);
      await tx.reliefDriver.deleteMany({ where: { id: { in: relief.map((r) => r.id) } } });
      for (const e of replaced) await log.updated("RaceEntry", e, await tx.raceEntry.update({ where: { id: e.id }, data: { substituteForId: null } }));

      // Cautions he was part of stay, without him.
      const cautions = await tx.caution.findMany({ where: { raceId: { in: raceIds }, involved: { some: { personId } } }, include: { involved: true } });
      for (const { involved, ...c } of cautions) await log.updated("Caution", Object.assign({ involved: involved.map((i) => i.personId) }, c), Object.assign({ involved: involved.map((i) => i.personId).filter((id) => id !== personId) }, c));
      await tx.cautionDriver.deleteMany({ where: { personId, cautionId: { in: cautions.map((c) => c.id) } } });

      // The entries, with what belongs to them.
      const ids = mine.map((e) => e.id);
      const led = await tx.leadSegment.findMany({ where: { entryId: { in: ids } } });
      for (const s of led) await log.deleted("LeadSegment", s);
      for (const r of await tx.reliefDriver.findMany({ where: { entryId: { in: ids } } })) await log.deleted("ReliefDriver", r);
      for (const e of mine) await log.deleted("RaceEntry", e);
      await tx.raceEntry.deleteMany({ where: { id: { in: ids } } });

      await closeRanks(tx, log, races, mine);

      // Points given or taken away by hand mean nothing without him.
      const gone = "seasonId" in where ? { seasonId: where.seasonId } : { raceId: where.raceId };
      const adjustments = await tx.pointsAdjustment.findMany({ where: { ...gone, personId } });
      for (const a of adjustments) await log.deleted("PointsAdjustment", a);
      await tx.pointsAdjustment.deleteMany({ where: { id: { in: adjustments.map((a) => a.id) } } });

      for (const race of races.filter((r) => r.resultsState === "PUBLISHED")) {
        const errors = (await analyzeOneRace(tx, race.id))?.analysis.stat.issues.filter((i) => i.level === "error").map((i) => i.message) ?? [];
        if (errors.length) throw new DomainError(`${race.name}: the results would no longer be valid. Nothing was changed:\n• ${errors.join("\n• ")}`);
      }
      // Places behind him changed, so every generated article about these races is written again.
      return { changeSetId: log.changeSetId, raceIds: published, seasonId: first.seasonId, words: [name], removed: true };
    },
    { reason, rebuildStats: async () => published.length > 0, checkContentLater: true, long: true },
  );
}

type RaceRow = Awaited<ReturnType<Tx["race"]["findMany"]>>[number];
type EntryRow = Awaited<ReturnType<Tx["raceEntry"]["findMany"]>>[number];

/** The cars behind the removed ones move up; the race's own facts follow. */
async function closeRanks(tx: Tx, log: Parameters<Parameters<typeof audited>[2]>[1], races: RaceRow[], removed: EntryRow[]) {
  const left = await tx.raceEntry.findMany({ where: { raceId: { in: races.map((r) => r.id) } } });
  const moved: { before: EntryRow; data: Pick<EntryRow, "finishPosition" | "startPosition" | "qualifyingPosition"> & { prizeMoney: string | null; intervalSeconds: string | null } }[] = [];
  for (const race of races) {
    const out = removed.filter((e) => e.raceId === race.id);
    const field = left.filter((e) => e.raceId === race.id);
    const up = (k: "finishPosition" | "startPosition" | "qualifyingPosition", v: number | null) => (v == null ? null : v - out.filter((o) => o[k] != null && o[k]! < v).length);
    const prizes = new Map([...field, ...out].filter((e) => e.finishPosition != null).map((e) => [e.finishPosition!, e.prizeMoney]));
    const next = field.map((e) => ({ before: e, finishPosition: up("finishPosition", e.finishPosition), startPosition: up("startPosition", e.startPosition), qualifyingPosition: up("qualifyingPosition", e.qualifyingPosition), intervalSeconds: e.intervalSeconds == null ? null : Number(e.intervalSeconds) }));
    const winner = next.find((e) => e.finishPosition === 1);
    const won = out.some((o) => o.finishPosition === 1);
    if (won && winner) {
      // Gaps were to him; they are now to the new winner.
      const gap = winner.intervalSeconds;
      for (const e of next) e.intervalSeconds = e === winner || gap == null || e.intervalSeconds == null ? null : Math.max(0.001, Number((e.intervalSeconds - gap).toFixed(3)));
    }
    for (const { before, ...d } of next) {
      const prize = d.finishPosition !== before.finishPosition && d.finishPosition != null ? (prizes.get(d.finishPosition) ?? before.prizeMoney) : before.prizeMoney;
      const interval = d.intervalSeconds == null ? null : String(d.intervalSeconds);
      if (d.finishPosition === before.finishPosition && d.startPosition === before.startPosition && d.qualifyingPosition === before.qualifyingPosition && (won ? interval === before.intervalSeconds?.toString() : true)) continue;
      moved.push({ before, data: { finishPosition: d.finishPosition, startPosition: d.startPosition, qualifyingPosition: d.qualifyingPosition, prizeMoney: prize?.toString() ?? null, intervalSeconds: interval } });
    }

    const data: Partial<Pick<RaceRow, "poleEntryId" | "mostLapsLedEntryId" | "fastestLapEntryId" | "fastestLapNumber" | "leaders" | "leadChanges" | "marginOfVictory" | "marginLaps">> & { fastestLapTimeSec?: null; fastestLapSpeedMph?: null; marginSeconds?: number | null } = {};
    const was = (id: string | null) => out.some((o) => o.id === id);
    if (was(race.poleEntryId)) data.poleEntryId = (next.find((e) => e.qualifyingPosition === 1) ?? next.find((e) => e.startPosition === 1))?.before.id ?? null;
    if (was(race.mostLapsLedEntryId)) {
      const most = Math.max(0, ...field.map((e) => e.lapsLed ?? 0));
      const top = field.filter((e) => most > 0 && e.lapsLed === most);
      data.mostLapsLedEntryId = top.length === 1 ? top[0]!.id : null;
    }
    if (was(race.fastestLapEntryId)) Object.assign(data, { fastestLapEntryId: null, fastestLapTimeSec: null, fastestLapSpeedMph: null, fastestLapNumber: null });
    // The counts included him: they are worked out from the laps still recorded.
    if (out.some((o) => (o.lapsLed ?? 0) > 0 || o.ledLap)) Object.assign(data, { leaders: null, leadChanges: null });
    if (out.some((o) => o.finishPosition === 1 || o.finishPosition === 2)) {
      const second = next.find((e) => e.finishPosition === 2);
      const laps = winner?.before.lapsCompleted != null && second?.before.lapsCompleted != null ? winner.before.lapsCompleted - second.before.lapsCompleted : null;
      const seconds = laps === 0 ? (second?.intervalSeconds ?? null) : null;
      Object.assign(data, { marginLaps: laps, marginSeconds: seconds, marginOfVictory: laps ? `${laps} ${laps === 1 ? "lap" : "laps"}` : seconds != null ? `${seconds.toFixed(3)} seconds` : null });
    }
    if (Object.keys(data).length) {
      // Deleting the entry already cleared some of these; the history shows the race as it was.
      await log.updated("Race", race, await tx.race.update({ where: { id: race.id }, data }));
    }
  }
  if (!moved.length) return;
  const where = { id: { in: moved.map((m) => m.before.id) } };
  // Positions are unique in a race: let go of them all before taking the new ones.
  await tx.raceEntry.updateMany({ where, data: { finishPosition: null } });
  await tx.$executeRaw`
    UPDATE "RaceEntry" e SET "finishPosition" = n.finish, "startPosition" = n.start, "qualifyingPosition" = n.qual, "prizeMoney" = n.prize, "intervalSeconds" = n.gap, "updatedAt" = now()
    FROM jsonb_to_recordset(${JSON.stringify(moved.map(({ before, data: d }) => ({ id: before.id, finish: d.finishPosition, start: d.startPosition, qual: d.qualifyingPosition, prize: d.prizeMoney, gap: d.intervalSeconds })))}::jsonb)
      AS n(id text, finish int, start int, qual int, prize numeric, gap numeric)
    WHERE e.id = n.id`;
  const after = new Map((await tx.raceEntry.findMany({ where })).map((e) => [e.id, e]));
  await log.updatedMany("RaceEntry", moved.map((m) => ({ before: m.before, after: after.get(m.before.id)! })));
}
