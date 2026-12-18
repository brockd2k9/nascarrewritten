import "server-only";
import { fromDateInput } from "@/lib/dates";
import { DomainError } from "@/lib/validation/form";
import { audited, type Actor } from "./audit";

export const TIMELINE_CATEGORIES = [
  "CHAMPIONSHIP",
  "MAJOR_VICTORY",
  "DRIVER_DEBUT",
  "RETIREMENT",
  "TEAM_FORMATION",
  "TEAM_DEVELOPMENT",
  "TRACK_DEVELOPMENT",
  "MANUFACTURER",
  "RULE_CHANGE",
  "RIVALRY",
  "HISTORICAL_DEVELOPMENT",
  "OTHER",
] as const;

export interface TimelineEventInput {
  year: number;
  date: string | null;
  category: (typeof TIMELINE_CATEGORIES)[number];
  title: string;
  description: string | null;
  importance: number;
  isPublic: boolean;
  personId: string | null;
  person2Id: string | null;
  teamId: string | null;
  trackId: string | null;
  manufacturerId: string | null;
  raceId: string | null;
  seasonId: string | null;
  documentId: string | null;
  canonStatus?: string;
}

function validate(i: TimelineEventInput) {
  if (i.year < 1900 || i.year > 2100) throw new DomainError("Enter a four-digit year.", { year: ["Invalid year"] });
  if (i.date && Number(i.date.slice(0, 4)) !== i.year) throw new DomainError("The date is not in the event's year.", { date: ["Must be in the same year"] });
  if (i.importance < 1 || i.importance > 3) throw new DomainError("Importance is 1, 2 or 3.");
  if (i.personId && i.person2Id && i.personId === i.person2Id) throw new DomainError("Choose two different people.");
}

const data = (i: TimelineEventInput) => ({
  year: i.year,
  date: i.date ? fromDateInput(i.date) : null,
  datePrecision: (i.date ? "DAY" : "YEAR") as never,
  category: i.category as never,
  title: i.title,
  description: i.description,
  importance: i.importance,
  isPublic: i.isPublic,
  personId: i.personId,
  person2Id: i.person2Id,
  teamId: i.teamId,
  trackId: i.trackId,
  manufacturerId: i.manufacturerId,
  raceId: i.raceId,
  seasonId: i.seasonId,
  documentId: i.documentId,
  ...(i.canonStatus ? { canonStatus: i.canonStatus as never } : {}),
});

export async function createTimelineEvent(actor: Actor, i: TimelineEventInput) {
  validate(i);
  return audited(actor, `Added timeline event: ${i.title}`, async (tx, log) => {
    const row = await tx.timelineEvent.create({ data: data(i) });
    await log.created("TimelineEvent", row);
    return row;
  });
}

export async function updateTimelineEvent(actor: Actor, id: string, i: TimelineEventInput) {
  validate(i);
  return audited(actor, `Updated timeline event: ${i.title}`, async (tx, log) => {
    const before = await tx.timelineEvent.findUniqueOrThrow({ where: { id } });
    const after = await tx.timelineEvent.update({ where: { id }, data: data(i) });
    await log.updated("TimelineEvent", before, after);
    return after;
  });
}

export async function deleteTimelineEvent(actor: Actor, id: string) {
  return audited(actor, "Deleted timeline event", async (tx, log) => {
    const before = await tx.timelineEvent.findUniqueOrThrow({ where: { id } });
    await tx.timelineEvent.delete({ where: { id } });
    await log.deleted("TimelineEvent", before);
  });
}

const ENTITY_FIELD: Record<string, "personId" | "teamId" | "trackId" | "manufacturerId" | "raceId" | "seasonId"> = {
  Person: "personId",
  Team: "teamId",
  Track: "trackId",
  Manufacturer: "manufacturerId",
  Race: "raceId",
  Season: "seasonId",
};

/**
 * Start a timeline event from a divergence note. Only the in-universe
 * outcome is copied — the real-world outcome, rationale and consequences
 * stay in the admin-only ledger. The event starts hidden so the wording can
 * be reviewed before it appears on the public timeline.
 */
export async function eventFromDivergence(actor: Actor, noteId: string) {
  return audited(actor, "Timeline event from divergence note", async (tx, log) => {
    const note = await tx.divergenceNote.findUniqueOrThrow({ where: { id: noteId } });
    if (note.decision !== "APPROVED") throw new DomainError("Only an approved alternate-history decision can become a timeline event. Approve it first.");
    if (!note.year) throw new DomainError("The divergence note has no year; add one first.");
    const field = note.entityType ? ENTITY_FIELD[note.entityType] : undefined;
    let link: Record<string, string> = {};
    if (field && note.entityId) {
      const model = field.replace("Id", "") as "person";
      const exists = await (tx as unknown as Record<string, { count(a: unknown): Promise<number> }>)[model]!.count({ where: { id: note.entityId } });
      if (exists) link = { [field]: note.entityId };
    }
    const row = await tx.timelineEvent.create({
      data: {
        year: note.year,
        datePrecision: "YEAR",
        category: "HISTORICAL_DEVELOPMENT",
        title: note.title,
        description: note.alternateOutcome,
        importance: 2,
        isPublic: false,
        divergenceNoteId: note.id,
        canonStatus: note.status,
        ...link,
      },
    });
    await log.created("TimelineEvent", row);
    return row;
  });
}

// ── front page ──

export const FEATURE_KINDS = ["FEATURED_STORY", "DRIVER_SPOTLIGHT", "RACE_OF_THE_WEEK", "PHOTO_FEATURE", "SEASON_RETROSPECTIVE", "CHAMPIONSHIP_FEATURE", "RIVALRY"] as const;

export interface FeatureSlotInput {
  kind: (typeof FEATURE_KINDS)[number];
  headline: string | null;
  blurb: string | null;
  documentId: string | null;
  personId: string | null;
  raceId: string | null;
  seasonId: string | null;
  mediaId: string | null;
  teamId: string | null;
  trackId: string | null;
}

const NEEDS: Record<FeatureSlotInput["kind"], (keyof FeatureSlotInput)[]> = {
  FEATURED_STORY: ["documentId"],
  DRIVER_SPOTLIGHT: ["personId"],
  RACE_OF_THE_WEEK: ["raceId"],
  PHOTO_FEATURE: ["mediaId"],
  SEASON_RETROSPECTIVE: ["seasonId", "documentId"],
  CHAMPIONSHIP_FEATURE: ["documentId", "seasonId"],
  RIVALRY: ["documentId"],
};

export async function createFeatureSlot(actor: Actor, i: FeatureSlotInput) {
  if (!NEEDS[i.kind].some((k) => i[k])) throw new DomainError(`Choose a ${NEEDS[i.kind].map((k) => k.replace("Id", "").replace("document", "story")).join(" or ")} for this feature.`);
  return audited(actor, "Added front-page feature", async (tx, log) => {
    const max = await tx.featureSlot.aggregate({ where: { kind: i.kind as never }, _max: { sortOrder: true } });
    const row = await tx.featureSlot.create({ data: { ...i, kind: i.kind as never, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
    await log.created("FeatureSlot", row);
    return row;
  });
}

export async function deleteFeatureSlot(actor: Actor, id: string) {
  return audited(actor, "Removed front-page feature", async (tx, log) => {
    const before = await tx.featureSlot.findUniqueOrThrow({ where: { id } });
    await tx.featureSlot.delete({ where: { id } });
    await log.deleted("FeatureSlot", before);
  });
}
