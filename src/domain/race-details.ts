import "server-only";
import type { z } from "zod";
import type { Tx } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import type { cautionRowSchema, delayRowSchema, raceDaySchema, redFlagRowSchema } from "@/lib/validation/results";
import { DATA_CATEGORY_LABELS, DATA_STATUS_VALUES } from "@/lib/validation/results";
import { analyzeOneRace } from "@/stats/db";
import type { ChangeLog, EntityType } from "./audit";
import { audited, type Actor } from "./audit";
import { assertSeasonWritable } from "./seasons";

/**
 * Race-day facts beyond the results grid: weather and delays, cautions, red
 * flags, leaders summary, margin, pole override, fastest lap and the
 * per-category completeness assessment. Changes to a race with published
 * results are corrections: they need a reason and recalculate statistics.
 */

async function guard(tx: Tx, raceId: string, reason: string | null) {
  const race = await tx.race.findUnique({ where: { id: raceId } });
  if (!race) throw new DomainError("Race not found.");
  await assertSeasonWritable(tx, race.seasonId);
  if (race.resultsState === "PUBLISHED" && !reason)
    throw new DomainError("This race's results are published. Give a reason for the correction.", { _reason: ["Explain what is being corrected and why"] });
  return race;
}

async function assertValidIfPublished(tx: Tx, raceId: string) {
  const race = await tx.race.findUniqueOrThrow({ where: { id: raceId }, select: { resultsState: true } });
  if (race.resultsState !== "PUBLISHED") return;
  const a = await analyzeOneRace(tx, raceId);
  const errors = (a?.analysis.stat.issues ?? []).filter((i) => i.level === "error").map((i) => i.message);
  if (errors.length) throw new DomainError(`Published results must stay valid. Nothing was saved:\n• ${errors.join("\n• ")}`);
}

const isPublished = (raceId: string) => async (tx: Tx) =>
  (await tx.race.findUniqueOrThrow({ where: { id: raceId }, select: { resultsState: true, status: true } })).resultsState === "PUBLISHED";

export async function updateRaceDay(actor: Actor, raceId: string, input: z.infer<typeof raceDaySchema>, reason: string | null) {
  return audited(
    actor,
    "Updated race-day details",
    async (tx, log) => {
      const before = await guard(tx, raceId, reason);
      for (const [field, id] of [
        ["poleEntryId", input.poleEntryId],
        ["fastestLapEntryId", input.fastestLapEntryId],
        ["mostLapsLedEntryId", input.mostLapsLedEntryId],
      ] as const) {
        if (!id) continue;
        const e = await tx.raceEntry.findUnique({ where: { id }, select: { raceId: true } });
        if (!e || e.raceId !== raceId) throw new DomainError("Choose an entry from this race.", { [field]: ["Not in this race"] });
      }
      if (input.poleNotAwarded && input.poleEntryId)
        throw new DomainError("Either name the pole winner or mark that no pole was awarded — not both.", { poleEntryId: ["Clear this or untick 'no pole'"] });
      const { originalDate, ...rest } = input;
      const after = await tx.race.update({
        where: { id: raceId },
        data: { ...rest, originalDate: originalDate ? new Date(`${originalDate}T00:00:00Z`) : null },
      });
      await log.updated("Race", before, after);
      await assertValidIfPublished(tx, raceId);
    },
    { reason, rebuildStats: isPublished(raceId) },
  );
}

/**
 * Save an ordered list of child rows (cautions, red flags, delays): rows
 * keep their id, are numbered 1..n in the given order, missing rows are
 * deleted. Numbers are moved out of the way first so reordering never
 * collides with the (race, number) uniqueness rule.
 */
async function saveOrdered<R extends { id: string | null }>(
  tx: Tx,
  log: ChangeLog,
  args: {
    raceId: string;
    type: EntityType;
    numberField: "number" | "sequence";
    model: "caution" | "redFlag" | "weatherDelay";
    rows: R[];
    data: (r: R, n: number) => Record<string, unknown>;
    afterWrite?: (id: string, r: R) => Promise<void>;
  },
) {
  const d = tx[args.model] as unknown as {
    findMany: (a: object) => Promise<{ id: string }[]>;
    update: (a: object) => Promise<{ id: string }>;
    create: (a: object) => Promise<{ id: string }>;
    delete: (a: object) => Promise<unknown>;
  };
  const existing = await d.findMany({ where: { raceId: args.raceId } });
  const byId = new Map(existing.map((e) => [e.id, e]));
  for (const r of args.rows) if (r.id && !byId.has(r.id)) throw new DomainError("A row belongs to another race or was deleted. Reload the page.");
  const keep = new Set(args.rows.map((r) => r.id));
  for (const e of existing) {
    if (keep.has(e.id)) {
      await d.update({ where: { id: e.id }, data: { [args.numberField]: 100000 + existing.indexOf(e) } });
      continue;
    }
    await d.delete({ where: { id: e.id } });
    await log.deleted(args.type, e);
  }
  for (const [i, r] of args.rows.entries()) {
    const data = { ...args.data(r, i + 1), [args.numberField]: i + 1 };
    if (r.id) {
      const after = await d.update({ where: { id: r.id }, data });
      await log.updated(args.type, byId.get(r.id)!, after);
      await args.afterWrite?.(after.id, r);
    } else {
      const row = await d.create({ data: { ...data, raceId: args.raceId } });
      await log.created(args.type, row);
      await args.afterWrite?.(row.id, r);
    }
  }
}

/** datetime-local values are wall-clock times at the track; stored as-is (UTC-normalised, no zone shift). */
const dt = (s: string | null) => (s ? new Date(/Z$|[+-]\d\d:\d\d$/.test(s) ? s : `${s.length === 16 ? `${s}:00` : s}Z`) : null);

export async function saveCautions(actor: Actor, raceId: string, rows: z.infer<typeof cautionRowSchema>[], reason: string | null) {
  return audited(
    actor,
    "Saved caution periods",
    async (tx, log) => {
      await guard(tx, raceId, reason);
      const people = [...new Set(rows.flatMap((r) => r.involved))];
      const inRace = new Set(
        (await tx.raceEntry.findMany({ where: { raceId, driverId: { in: people } }, select: { driverId: true } })).map((e) => e.driverId),
      );
      for (const p of people) if (!inRace.has(p)) throw new DomainError("Drivers involved in a caution must be entered in this race.");
      await saveOrdered(tx, log, {
        raceId,
        type: "Caution",
        numberField: "number",
        model: "caution",
        rows,
        data: (r) => ({ startLap: r.startLap, greenLap: r.greenLap, laps: r.laps ?? (r.startLap !== null && r.greenLap !== null ? r.greenLap - r.startLap : null), reason: r.reason, notes: r.notes }),
        afterWrite: async (id, r) => {
          await tx.cautionDriver.deleteMany({ where: { cautionId: id } });
          if (r.involved.length) await tx.cautionDriver.createMany({ data: r.involved.map((personId) => ({ cautionId: id, personId })) });
        },
      });
      await assertValidIfPublished(tx, raceId);
    },
    { reason, rebuildStats: isPublished(raceId) },
  );
}

export async function saveRedFlags(actor: Actor, raceId: string, rows: z.infer<typeof redFlagRowSchema>[], reason: string | null) {
  return audited(
    actor,
    "Saved red flags",
    async (tx, log) => {
      await guard(tx, raceId, reason);
      await saveOrdered(tx, log, {
        raceId,
        type: "RedFlag",
        numberField: "number",
        model: "redFlag",
        rows,
        data: (r) => ({
          lap: r.lap,
          reason: r.reason,
          durationMinutes:
            r.durationMinutes ?? (r.startedAt && r.resumedAt ? Math.round((dt(r.resumedAt)!.getTime() - dt(r.startedAt)!.getTime()) / 60000) : null),
          startedAt: dt(r.startedAt),
          resumedAt: dt(r.resumedAt),
          notes: r.notes,
        }),
      });
      await assertValidIfPublished(tx, raceId);
    },
    { reason, rebuildStats: isPublished(raceId) },
  );
}

export async function saveWeatherDelays(actor: Actor, raceId: string, rows: z.infer<typeof delayRowSchema>[], reason: string | null) {
  return audited(
    actor,
    "Saved weather delays",
    async (tx, log) => {
      await guard(tx, raceId, reason);
      await saveOrdered(tx, log, {
        raceId,
        type: "WeatherDelay",
        numberField: "sequence",
        model: "weatherDelay",
        rows,
        data: (r) => ({
          lap: r.lap,
          durationMinutes:
            r.durationMinutes ?? (r.startedAt && r.resumedAt ? Math.round((dt(r.resumedAt)!.getTime() - dt(r.startedAt)!.getTime()) / 60000) : null),
          startedAt: dt(r.startedAt),
          resumedAt: dt(r.resumedAt),
          reason: r.reason,
          notes: r.notes,
        }),
      });
      await assertValidIfPublished(tx, raceId);
    },
    { reason, rebuildStats: isPublished(raceId) },
  );
}

type Category = keyof typeof DATA_CATEGORY_LABELS;

/** status "" = not assessed (row removed → shown as derived from the data). */
export async function saveDataStatuses(actor: Actor, raceId: string, values: Record<Category, { status: string; notes: string | null }>, reason: string | null) {
  return audited(
    actor,
    "Updated data completeness",
    async (tx, log) => {
      await guard(tx, raceId, reason);
      for (const category of Object.keys(DATA_CATEGORY_LABELS) as Category[]) {
        const v = values[category];
        const before = await tx.raceDataStatus.findUnique({ where: { raceId_category: { raceId, category } } });
        const withId = <T extends object>(row: T) => ({ id: `${raceId}:${category}`, ...row });
        if (!v || !v.status) {
          if (before) {
            await tx.raceDataStatus.delete({ where: { raceId_category: { raceId, category } } });
            await log.deleted("RaceDataStatus", withId(before));
          }
          continue;
        }
        if (!(DATA_STATUS_VALUES as readonly string[]).includes(v.status)) throw new DomainError("Unknown status.");
        const status = v.status as (typeof DATA_STATUS_VALUES)[number];
        const after = await tx.raceDataStatus.upsert({
          where: { raceId_category: { raceId, category } },
          create: { raceId, category, status, notes: v.notes },
          update: { status, notes: v.notes },
        });
        if (before) await log.updated("RaceDataStatus", withId(before), withId(after));
        else await log.created("RaceDataStatus", withId(after));
      }
    },
    { reason, rebuildStats: isPublished(raceId) },
  );
}
