import "server-only";
import type { Tx } from "@/lib/db";
import type { ChangeLog, EntityType } from "./audit";

/**
 * Removing a race or a season together with everything that only exists as
 * part of it. Results never have to be cleared by hand first.
 *
 * - Results and race-day details, points adjustments, and links from other
 *   records to the race or season are deleted.
 * - Written work survives: recaps, summaries and timeline events are detached,
 *   and a published recap or summary is withdrawn, since its page is gone.
 *
 * Every row is logged, children before parents, so the change history holds a
 * complete copy and replaying it backwards recreates parents first.
 */

type Row = { id: string };
type Target = { raceId: string } | { seasonId: string };

async function logAll(log: ChangeLog, type: EntityType, rows: Row[]) {
  for (const r of rows) await log.deleted(type, r);
}

/** Detach writing from a race or season, and delete the links pointing at it. */
async function releaseReferences(tx: Tx, log: ChangeLog, target: Target) {
  const detached = "raceId" in target ? { raceId: null } : { seasonId: null };

  for (const doc of await tx.contentDocument.findMany({ where: target })) {
    if (doc.publishedRevisionId) {
      const rev = await tx.contentRevision.findUniqueOrThrow({ where: { id: doc.publishedRevisionId } });
      await log.updated("ContentRevision", rev, await tx.contentRevision.update({ where: { id: rev.id }, data: { status: "SUPERSEDED" } }));
    }
    const after = await tx.contentDocument.update({ where: { id: doc.id }, data: { ...detached, publishedRevisionId: null } });
    await log.updated("ContentDocument", doc, after);
  }
  for (const event of await tx.timelineEvent.findMany({ where: target })) {
    await log.updated("TimelineEvent", event, await tx.timelineEvent.update({ where: { id: event.id }, data: detached }));
  }

  await logAll(log, "ContentRelation", await tx.contentRelation.findMany({ where: target }));
  await tx.contentRelation.deleteMany({ where: target });
  await logAll(log, "MediaLink", await tx.mediaLink.findMany({ where: target }));
  await tx.mediaLink.deleteMany({ where: target });
  await logAll(log, "FeatureSlot", await tx.featureSlot.findMany({ where: target }));
  await tx.featureSlot.deleteMany({ where: target });
  await logAll(log, "DivergenceLink", await tx.divergenceLink.findMany({ where: target }));
  await tx.divergenceLink.deleteMany({ where: target });
  await logAll(log, "StorylineLink", await tx.storylineLink.findMany({ where: target }));
  await tx.storylineLink.deleteMany({ where: target });
  await logAll(log, "PointsAdjustment", await tx.pointsAdjustment.findMany({ where: target }));
  await tx.pointsAdjustment.deleteMany({ where: target });
}

/** Delete one race and its results. The caller checks that the season is writable. */
export async function removeRace(tx: Tx, log: ChangeLog, raceId: string) {
  const original = await tx.race.findUniqueOrThrow({ where: { id: raceId } });
  await releaseReferences(tx, log, { raceId });

  // The race and its entries point at each other; let go of the entries first.
  const race = await tx.race.update({ where: { id: raceId }, data: { poleEntryId: null, mostLapsLedEntryId: null, fastestLapEntryId: null } });
  if (original.poleEntryId || original.mostLapsLedEntryId || original.fastestLapEntryId) await log.updated("Race", original, race);

  const where = { raceId };
  await logAll(log, "LeadSegment", await tx.leadSegment.findMany({ where }));
  await logAll(log, "ReliefDriver", await tx.reliefDriver.findMany({ where: { entry: where } }));
  for (const { involved, ...caution } of await tx.caution.findMany({ where, include: { involved: true } }))
    await log.deleted("Caution", Object.assign({ involvedPersonIds: involved.map((x) => x.personId) }, caution));
  await logAll(log, "RedFlag", await tx.redFlag.findMany({ where }));
  await logAll(log, "WeatherDelay", await tx.weatherDelay.findMany({ where }));
  await logAll(log, "RaceDataStatus", (await tx.raceDataStatus.findMany({ where })).map((s) => ({ ...s, id: `${s.raceId}:${s.category}` })));
  await logAll(log, "RaceEntry", await tx.raceEntry.findMany({ where }));

  // The rows logged above go with the race (ON DELETE CASCADE).
  await tx.race.delete({ where: { id: raceId } });
  await log.deleted("Race", race);
}

/** Delete a season with all its races and results. The caller checks the lock. */
export async function removeSeason(tx: Tx, log: ChangeLog, seasonId: string) {
  for (const { id } of await tx.race.findMany({ where: { seasonId }, select: { id: true }, orderBy: { sequence: "asc" } })) await removeRace(tx, log, id);
  await releaseReferences(tx, log, { seasonId });
  const season = await tx.season.delete({ where: { id: seasonId } });
  await log.deleted("Season", season);
}
