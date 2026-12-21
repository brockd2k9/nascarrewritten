import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { Db, Tx } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import { verifyStats } from "@/stats/db";
import { audited, type Actor, type EntityType } from "@/domain/audit";

/**
 * Generic revert of a ChangeSet: deletes what it created, restores the
 * before-image of what it updated and recreates what it deleted, in reverse
 * order, as a new ChangeSet. Refused when a later change touched the same
 * records (reverting would silently discard that later work) or when a
 * season involved is locked. Statistics are rebuilt and verified in the same
 * transaction.
 */

const STRIP = new Set(["createdAt", "updatedAt"]);

/** Optional JSON columns: an empty one is restored as SQL NULL, not as the JSON value null. */
const NULLABLE_JSON: Partial<Record<EntityType, string[]>> = {
  ContentDocument: ["factSnapshot"],
  ContentRevision: ["sections", "checks", "aiContext"],
};

function model(tx: Tx, type: EntityType) {
  const key = type.charAt(0).toLowerCase() + type.slice(1);
  const d = (tx as unknown as Record<string, unknown>)[key] as
    | {
        findUnique: (a: object) => Promise<Record<string, unknown> | null>;
        create: (a: object) => Promise<Record<string, unknown>>;
        update: (a: object) => Promise<Record<string, unknown>>;
        delete: (a: object) => Promise<unknown>;
      }
    | undefined;
  if (!d) throw new DomainError(`Cannot revert records of type ${type}.`);
  return d;
}

/** Composite-key rows are logged with a synthetic id. */
function where(type: EntityType, id: string) {
  if (type === "RaceDataStatus") {
    const [raceId, category] = id.split(":");
    return { raceId_category: { raceId, category } };
  }
  return { id };
}

function dataOf(type: EntityType, snap: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(snap)) {
    if (STRIP.has(k) || k === "involvedPersonIds") continue;
    if (type === "RaceDataStatus" && k === "id") continue;
    out[k] = v === null ? null : v;
  }
  // JSON columns must not receive a bare null.
  if (type === "PointsSystem" && out.rules === null) out.rules = Prisma.JsonNull;
  for (const k of NULLABLE_JSON[type] ?? []) if (out[k] === null) out[k] = Prisma.DbNull;
  return out;
}

async function seasonsOf(tx: Tx, records: { entityType: string; entityId: string; before: unknown; after: unknown }[]) {
  const seasonIds = new Set<string>();
  const raceIds = new Set<string>();
  for (const r of records) {
    const snap = (r.after ?? r.before) as Record<string, unknown> | null;
    if (!snap) continue;
    if (r.entityType === "Season") seasonIds.add(r.entityId);
    if (r.entityType === "Race" && typeof snap.seasonId === "string") seasonIds.add(snap.seasonId);
    if (r.entityType === "PointsAdjustment" && typeof snap.seasonId === "string") seasonIds.add(snap.seasonId);
    if (typeof snap.raceId === "string") raceIds.add(snap.raceId);
  }
  if (raceIds.size) for (const r of await tx.race.findMany({ where: { id: { in: [...raceIds] } }, select: { seasonId: true } })) seasonIds.add(r.seasonId);
  return seasonIds;
}

export async function revertChangeSet(actor: Actor, changeSetId: string, reason: string) {
  if (!reason.trim()) throw new DomainError("Give a reason for the rollback.", { reason: ["Required"] });
  const cs = await (await import("@/lib/db")).db.changeSet.findUnique({ where: { id: changeSetId } });
  if (!cs) throw new DomainError("That change set no longer exists.");
  if (cs.revertedAt || cs.status === "REVERTED") throw new DomainError("This change set has already been rolled back.");
  return audited(
    actor,
    `Rolled back: ${cs.summary}`.slice(0, 300),
    async (tx, log) => {
      const records = await tx.changeRecord.findMany({ where: { changeSetId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
      // Later changes to the same records?
      const later = await tx.changeRecord.findMany({
        where: {
          changeSetId: { not: changeSetId },
          changeSet: { createdAt: { gt: cs.createdAt }, status: { not: "REVERTED" } },
          OR: records.map((r) => ({ entityType: r.entityType, entityId: r.entityId })),
        },
        include: { changeSet: { select: { summary: true, createdAt: true } } },
        take: 10,
      });
      const ownLater = later.filter((l) => l.changeSetId !== log.changeSetId);
      if (ownLater.length) {
        const list = ownLater.map((l) => `${l.entityType} changed by "${l.changeSet.summary}" on ${l.changeSet.createdAt.toISOString().slice(0, 16).replace("T", " ")}`);
        throw new DomainError(`Records written by this import were changed afterwards, so rolling it back would discard later work:\n• ${[...new Set(list)].join("\n• ")}`);
      }
      const seasons = await seasonsOf(tx, records as never);
      if (seasons.size) {
        const locked = await tx.season.findMany({ where: { id: { in: [...seasons] }, isLocked: true }, select: { year: true } });
        if (locked.length) throw new DomainError(`The ${locked.map((s) => s.year).join(", ")} season${locked.length > 1 ? "s are" : " is"} locked. Unlock (with a reason) before rolling back.`);
      }
      // Free finish positions of entries about to be restored, so restores never collide.
      for (const r of records) {
        if (r.entityType !== "RaceEntry" || r.operation !== "UPDATE") continue;
        const exists = await tx.raceEntry.findUnique({ where: { id: r.entityId }, select: { id: true } });
        if (exists) await tx.raceEntry.update({ where: { id: r.entityId }, data: { finishPosition: null } });
      }
      for (const r of [...records].reverse()) {
        const type = r.entityType as EntityType;
        const d = model(tx, type);
        const w = where(type, r.entityId);
        if (r.operation === "CREATE") {
          const cur = await d.findUnique({ where: w });
          if (!cur) continue;
          try {
            await d.delete({ where: w });
          } catch (e) {
            if (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === "P2003" || e.code === "P2014"))
              throw new DomainError(`A ${type.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()} created by this import is now used by records added later (for example entries in another race or a later import). Roll those back or remove them first; nothing was rolled back.`);
            throw e;
          }
          await log.deleted(type, { ...cur, id: r.entityId });
        } else if (r.operation === "UPDATE") {
          const cur = await d.findUnique({ where: w });
          if (!cur) throw new DomainError(`A ${type} changed by this import no longer exists.`);
          const before = r.before as Record<string, unknown>;
          const after = await d.update({ where: w, data: dataOf(type, before) });
          await log.updated(type, { ...cur, id: r.entityId }, { ...after, id: r.entityId });
        } else {
          const before = r.before as Record<string, unknown>;
          const row = await d.create({ data: dataOf(type, before) });
          if (type === "Caution" && Array.isArray(before.involvedPersonIds) && before.involvedPersonIds.length)
            await tx.cautionDriver.createMany({ data: (before.involvedPersonIds as string[]).map((personId) => ({ cautionId: String(row.id), personId })) });
          await log.created(type, { ...row, id: r.entityId } as { id: string });
        }
      }
      await tx.changeSet.update({ where: { id: changeSetId }, data: { status: "REVERTED", revertedAt: new Date() } });
      await tx.changeSet.update({ where: { id: log.changeSetId }, data: { revertOfId: changeSetId } });
      return { changeSetId: log.changeSetId, records: records.length };
    },
    {
      reason,
      rebuildStats: true,
      keepEmpty: true,
      afterRebuild: async (tx) => {
        const v = await verifyStats(tx as unknown as Db);
        if (v.discrepancies.length) throw new DomainError(`Statistics did not verify after the rollback (${v.discrepancies.length} discrepancies); nothing was rolled back.`);
      },
    },
  );
}
