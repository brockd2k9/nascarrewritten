import "server-only";
import { assertAliveFor } from "./death";
import type { z } from "zod";
import type { Tx } from "@/lib/db";
import { displayName } from "@/lib/format";
import { DomainError } from "@/lib/validation/form";
import type { quickPersonSchema, quickTeamSchema, reliefSchema, ResultRow } from "@/lib/validation/results";
import { STATUS_SHORT } from "@/lib/validation/results";
import { analyzeOneRace } from "@/stats/db";
import { audited, type Actor } from "./audit";
import { resolveSlug } from "./crud";
import { assertSeasonWritable } from "./seasons";

/**
 * Race results: the grid save, publishing and corrections.
 *
 * Draft results are invisible to the public and to the statistics engine.
 * Published results are live: every change to them is a correction that
 * needs a written reason, must leave the race valid, and recalculates every
 * statistic in the same transaction.
 */

async function raceForWrite(tx: Tx, raceId: string) {
  const race = await tx.race.findUnique({ where: { id: raceId }, include: { season: { select: { year: true } } } });
  if (!race) throw new DomainError("Race not found.");
  await assertSeasonWritable(tx, race.seasonId);
  return race;
}

function blockingErrors(issues: { level: string; message: string }[]) {
  return issues.filter((i) => i.level === "error").map((i) => i.message);
}

function entryData(r: ResultRow, sortOrder: number) {
  const { id: _id, ...rest } = r;
  void _id;
  return {
    ...rest,
    // A recorded name is only kept while the identity is unresolved.
    recordedDriverName: r.driverId ? null : r.recordedDriverName,
    finishStatusCategory: r.entryOutcome === "FINISHED" ? ("RUNNING" as const) : null,
    sortOrder,
  };
}

export async function saveResults(actor: Actor, raceId: string, rows: ResultRow[], reason: string | null) {
  // Duplicate positions would hit database constraints; say so plainly first.
  for (const f of ["finishPosition", "startPosition", "qualifyingPosition"] as const) {
    const seen = new Map<number, number>();
    rows.forEach((r, i) => {
      const v = r[f];
      if (v === null) return;
      if (seen.has(v)) throw new DomainError(`Rows ${seen.get(v)! + 1} and ${i + 1} have the same ${f.replace("Position", " position")} (${v}).`);
      seen.set(v, i);
    });
  }
  let published = false;
  return audited(
    actor,
    "Saved race results",
    async (tx, log) => {
      const race = await raceForWrite(tx, raceId);
      published = race.resultsState === "PUBLISHED";
      if (published && !reason) {
        throw new DomainError("These results are published. Give a reason for the correction.", { _reason: ["Explain what is being corrected and why"] });
      }
      const existing = await tx.raceEntry.findMany({ where: { raceId } });
      const byId = new Map(existing.map((e) => [e.id, e]));
      for (const r of rows) if (r.id && !byId.has(r.id)) throw new DomainError("A row belongs to another race or was deleted. Reload the page.");

      // Nobody is entered in a race after the driver's recorded death.
      await assertAliveFor(tx, raceId, rows.filter((r) => !r.id || byId.get(r.id)!.driverId !== r.driverId).map((r) => r.driverId));

      // Car models must belong to the chosen manufacturer.
      const modelIds = [...new Set(rows.map((r) => r.carModelId).filter((x): x is string => !!x))];
      const models = new Map((await tx.carModel.findMany({ where: { id: { in: modelIds } } })).map((m) => [m.id, m]));
      rows.forEach((r, i) => {
        const m = r.carModelId ? models.get(r.carModelId) : null;
        if (r.carModelId && !m) throw new DomainError(`Row ${i + 1}: unknown car model.`);
        if (m && r.manufacturerId && m.manufacturerId !== r.manufacturerId) throw new DomainError(`Row ${i + 1}: the ${m.name} is not made by the selected manufacturer.`);
        if (m && !r.manufacturerId) r.manufacturerId = m.manufacturerId;
      });

      // 1. Free finish positions that move, so reordering never collides.
      const keepIds = new Set(rows.map((r) => r.id).filter(Boolean));
      for (const r of rows) {
        const before = r.id ? byId.get(r.id) : null;
        if (before && before.finishPosition !== null && before.finishPosition !== r.finishPosition)
          await tx.raceEntry.update({ where: { id: before.id }, data: { finishPosition: null } });
      }
      // 2. Deletes
      for (const e of existing) {
        if (keepIds.has(e.id)) continue;
        await tx.raceEntry.delete({ where: { id: e.id } });
        await log.deleted("RaceEntry", e);
      }
      // 3. Updates and creates, in grid order
      for (const [i, r] of rows.entries()) {
        const data = entryData(r, i);
        if (r.id) {
          const after = await tx.raceEntry.update({ where: { id: r.id }, data });
          await log.updated("RaceEntry", byId.get(r.id)!, after);
        } else {
          const row = await tx.raceEntry.create({ data: { ...data, raceId } });
          await log.created("RaceEntry", row);
        }
      }
      if (race.resultsState === "NOT_ENTERED" && rows.length > 0) {
        const after = await tx.race.update({ where: { id: raceId }, data: { resultsState: "DRAFT" } });
        await log.updated("Race", race, after);
      }
      if (published) {
        const a = await analyzeOneRace(tx, raceId);
        const errors = blockingErrors(a?.analysis.stat.issues ?? []);
        if (errors.length) throw new DomainError(`Published results must stay valid. Nothing was saved:\n• ${errors.join("\n• ")}`);
      }
    },
    { reason, rebuildStats: async () => published },
  );
}

export async function publishResults(actor: Actor, raceId: string) {
  return audited(
    actor,
    "Published race results",
    async (tx, log) => {
      const race = await raceForWrite(tx, raceId);
      if (race.resultsState === "PUBLISHED") throw new DomainError("These results are already published.");
      if (race.status !== "COMPLETED") throw new DomainError(`Only a completed race can have official results. This race is ${race.status.toLowerCase()} — change its status first.`);
      const a = await analyzeOneRace(tx, raceId);
      if (!a || a.analysis.entries.length === 0) throw new DomainError("Enter the results before publishing.");
      const errors = blockingErrors(a.analysis.stat.issues);
      if (errors.length) throw new DomainError(`Fix these problems before publishing:\n• ${errors.join("\n• ")}`);
      const after = await tx.race.update({ where: { id: raceId }, data: { resultsState: "PUBLISHED", resultsPublishedAt: new Date() } });
      await log.updated("Race", race, after);
    },
    { rebuildStats: true },
  );
}

export async function unpublishResults(actor: Actor, raceId: string, reason: string | null) {
  if (!reason) throw new DomainError("Give a reason for withdrawing published results.", { _reason: ["Required"] });
  return audited(
    actor,
    "Withdrew published race results",
    async (tx, log) => {
      const race = await raceForWrite(tx, raceId);
      if (race.resultsState !== "PUBLISHED") throw new DomainError("These results are not published.");
      const after = await tx.race.update({ where: { id: raceId }, data: { resultsState: "DRAFT", resultsPublishedAt: null } });
      await log.updated("Race", race, after);
    },
    { reason, rebuildStats: true },
  );
}

// ── Relief drivers (never affect statistics: credit stays with the starter) ──

type ReliefInput = z.infer<typeof reliefSchema>;

export async function addRelief(actor: Actor, raceId: string, input: ReliefInput) {
  return audited(actor, "Added relief driver", async (tx, log) => {
    await raceForWrite(tx, raceId);
    const entry = await tx.raceEntry.findUnique({ where: { id: input.entryId } });
    if (!entry || entry.raceId !== raceId) throw new DomainError("Choose an entry from this race.", { entryId: ["Not in this race"] });
    if (entry.driverId === input.personId) throw new DomainError("The relief driver must be someone other than the starting driver.", { personId: ["Same as the starter"] });
    const row = await tx.reliefDriver.create({ data: input });
    await log.created("ReliefDriver", row);
  });
}

export async function deleteRelief(actor: Actor, raceId: string, id: string) {
  return audited(actor, "Removed relief driver", async (tx, log) => {
    await raceForWrite(tx, raceId);
    const before = await tx.reliefDriver.findUniqueOrThrow({ where: { id }, include: { entry: { select: { raceId: true } } } });
    if (before.entry.raceId !== raceId) throw new DomainError("That relief stint belongs to another race.");
    const { entry: _e, ...row } = before;
    void _e;
    await tx.reliefDriver.delete({ where: { id } });
    await log.deleted("ReliefDriver", row);
  });
}

// ── Inline creation from the grid ──

export async function quickCreateDriver(actor: Actor, input: z.infer<typeof quickPersonSchema>) {
  const name = displayName({ firstName: input.firstName, lastName: input.lastName, nickname: null, suffix: null });
  return audited(actor, `Created driver ${name} from the results grid`, async (tx, log) => {
    const slug = await resolveSlug(tx, "person", null, name);
    const row = await tx.person.create({ data: { firstName: input.firstName, lastName: input.lastName, slug, roles: ["DRIVER"] } });
    await log.created("Person", row);
    return row;
  });
}

export async function quickCreateTeam(actor: Actor, input: z.infer<typeof quickTeamSchema>) {
  return audited(actor, `Created team ${input.name} from the results grid`, async (tx, log) => {
    const slug = await resolveSlug(tx, "team", null, input.name);
    const row = await tx.team.create({ data: { name: input.name, slug } });
    await log.created("Team", row);
    return row;
  });
}

export { STATUS_SHORT };
