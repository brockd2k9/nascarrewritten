import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db, type Tx } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import { REBUILD_TX_OPTIONS, rebuildStats } from "@/stats/db";
import { flagStaleContent } from "@/editorial/stale";

/**
 * Every write in the system goes through `audited`. It opens one database
 * transaction, records a ChangeSet, and lets the caller log each entity
 * change with a before/after snapshot. If anything throws, nothing is saved —
 * neither the data nor the audit trail.
 */

export type EntityType =
  | "UniverseSetting"
  | "Series"
  | "SeriesName"
  | "Season"
  | "PointsSystem"
  | "PointsAdjustment"
  | "Track"
  | "TrackName"
  | "TrackLayout"
  | "Race"
  | "RaceEntry"
  | "ReliefDriver"
  | "Person"
  | "PersonAlias"
  | "PersonTimelineEvent"
  | "Team"
  | "TeamName"
  | "TeamOwnership"
  | "Manufacturer"
  | "CarModel"
  | "ContentDocument"
  | "ContentRevision"
  | "DivergenceNote"
  | "WeatherDelay"
  | "Caution"
  | "RedFlag"
  | "LeadSegment"
  | "RaceDataStatus"
  | "ContentRelation"
  | "ContentReviewFlag"
  | "MediaAsset"
  | "MediaLink"
  | "TimelineEvent"
  | "FeatureSlot"
  | "SeasonPlan"
  | "SeasonPlanStanding"
  | "SeasonPlanItem"
  | "DivergenceLink"
  | "ContinuityException"
  | "ContinuityRun"
  | "ResearchReference"
  | "Storyline"
  | "StorylineLink"
  | "StorylineBeat"
  | "SafetyMeasure"
  | "Sponsor"
  | "TeamSponsorship"
  | "ManufacturerChange"
  | "PersonLink"
  | "RippleQuestion"
  | "RuleChange"
  | "ScheduleChange"
  | "CrewChiefTenure"
  | "TeamMakeSwitch"
  | "SimRating"
  | "SimEra"
  | "DriverRelationship"
  | "DriverRelationshipEvent"
  | "SimulationRun"
  | "SimulationJob"
  | "RaceWeekend"
  | "HistoricalStatLine"
  | "HistoricalImport"
  | "ContentBackup"
  | "ConsequenceProposal";

export interface Actor {
  id: string;
}

/** JSON-safe snapshot (Decimal -> string, Date -> ISO string). */
export function snapshot(row: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(row)) as Prisma.InputJsonValue;
}

export interface ChangeLog {
  /** The ChangeSet these records belong to. */
  changeSetId: string;
  created(type: EntityType, row: { id: string | number }): Promise<void>;
  /** Many new rows of one type in one statement (bulk loads). */
  createdMany(type: EntityType, rows: { id: string }[]): Promise<void>;
  updated(type: EntityType, before: { id: string | number }, after: { id: string | number }): Promise<void>;
  /** Many changed rows of one type in one statement (bulk updates). */
  updatedMany(type: EntityType, pairs: { before: { id: string }; after: { id: string } }[]): Promise<void>;
  deleted(type: EntityType, before: { id: string | number }): Promise<void>;
}

export interface AuditOptions {
  /** Why the change was made (shown in history; required for some operations). */
  reason?: string | null;
  /**
   * Recalculate all derived statistics inside the same transaction, after
   * the change. Pass a function to decide once the change is made (e.g. only
   * when the race's results are published).
   */
  rebuildStats?: boolean | ((tx: Tx) => Promise<boolean>);
  /** The caller checks published writing itself after the change is saved (flagStaleContent), so a large change saves quickly. */
  checkContentLater?: boolean;
  /** Runs after the rebuild, still inside the transaction (e.g. verification). Throw to roll everything back. */
  afterRebuild?: (tx: Tx, changeSetId: string) => Promise<void>;
  /** Keep an empty ChangeSet instead of deleting it. */
  keepEmpty?: boolean;
  /** A large bulk change: allow the transaction as long as a statistics rebuild. */
  long?: boolean;
}

export async function audited<T>(
  actor: Actor,
  summary: string,
  fn: (tx: Tx, log: ChangeLog) => Promise<T>,
  options: AuditOptions = {},
): Promise<T> {
  try {
    return await db.$transaction(async (tx) => {
      const changeSet = await tx.changeSet.create({
        data: {
          authorId: actor.id,
          summary: summary.slice(0, 300),
          reason: options.reason ?? null,
          status: "PUBLISHED",
          publishedAt: new Date(),
        },
      });
      let count = 0;
      const record = async (
        entityType: EntityType,
        entityId: string | number,
        operation: "CREATE" | "UPDATE" | "DELETE",
        before: unknown,
        after: unknown,
      ) => {
        count++;
        await tx.changeRecord.create({
          data: {
            changeSetId: changeSet.id,
            entityType,
            entityId: String(entityId),
            operation,
            before: before === null ? Prisma.DbNull : snapshot(before),
            after: after === null ? Prisma.DbNull : snapshot(after),
          },
        });
      };
      const log: ChangeLog = {
        changeSetId: changeSet.id,
        created: (type, row) => record(type, row.id, "CREATE", null, row),
        createdMany: async (entityType, rows) => {
          count += rows.length;
          await tx.changeRecord.createMany({
            data: rows.map((r) => ({ changeSetId: changeSet.id, entityType, entityId: r.id, operation: "CREATE" as const, before: Prisma.DbNull, after: snapshot(r) })),
          });
        },
        updated: async (type, before, after) => {
          if (JSON.stringify(snapshot(before)) === JSON.stringify(snapshot(after))) return;
          await record(type, after.id, "UPDATE", before, after);
        },
        updatedMany: async (entityType, pairs) => {
          const changed = pairs.filter((p) => JSON.stringify(snapshot(p.before)) !== JSON.stringify(snapshot(p.after)));
          count += changed.length;
          if (!changed.length) return;
          await tx.changeRecord.createMany({
            data: changed.map((p) => ({ changeSetId: changeSet.id, entityType, entityId: p.after.id, operation: "UPDATE" as const, before: snapshot(p.before), after: snapshot(p.after) })),
          });
        },
        deleted: (type, before) => record(type, before.id, "DELETE", before, null),
      };
      const result = await fn(tx, log);
      // A change set with no records (e.g. an edit that changed nothing) is noise.
      if (count === 0 && !options.keepEmpty) {
        await tx.changeSet.delete({ where: { id: changeSet.id } });
        return result;
      }
      const rebuild = typeof options.rebuildStats === "function" ? await options.rebuildStats(tx) : !!options.rebuildStats;
      if (rebuild) {
        await rebuildStats(tx, `ChangeSet ${changeSet.id}: ${summary}`);
        // Published writing that depended on what changed is flagged for editorial review.
        if (!options.checkContentLater) await flagStaleContent(tx, { changeSetId: changeSet.id });
      }
      if (options.afterRebuild) await options.afterRebuild(tx, changeSet.id);
      return result;
    }, options.rebuildStats || options.long ? REBUILD_TX_OPTIONS : undefined);
  } catch (e) {
    throw translatePrismaError(e);
  }
}

/** Turn database constraint errors into messages an administrator can act on. */
export function translatePrismaError(e: unknown): unknown {
  if (e instanceof DomainError) return e;
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2002") {
      const target = (e.meta?.target as string[] | string | undefined) ?? "";
      const fields = Array.isArray(target) ? target.join(", ") : String(target);
      return new DomainError(`That value is already in use (${fields || "unique field"}).`);
    }
    if (e.code === "P2003" || e.code === "P2014") {
      return new DomainError("This record is still referenced by other records (for example race entries). Remove those references first.");
    }
    if (e.code === "P2025") return new DomainError("The record no longer exists. It may have been deleted.");
  }
  const msg = e instanceof Error ? e.message : String(e);
  const check = /violates check constraint "([^"]+)"/.exec(msg);
  if (check) return new DomainError(`The database rejected this change (rule: ${check[1]}).`);
  return e;
}
