import { z } from "zod";
import { CanonDecisionStatus, PlanItemKind, ResearchConfidence, ResearchKind, StorylineKind } from "@/generated/prisma/enums";
import { checkbox, enumField, optId, optInt, optText, optYear, reqText } from "./form";
import { partialDateField } from "./partial-date";

const vals = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];

export const CANON_ENUMS = {
  planItemKind: vals(PlanItemKind),
  researchKind: vals(ResearchKind),
  confidence: vals(ResearchConfidence),
  decision: vals(CanonDecisionStatus),
  storylineKind: vals(StorylineKind),
};

export const PLAN_POSITIONS = 10;

export const seasonPlanSchema = z.object({
  plannedRaceCount: optInt(1, 100),
  pointsSystemId: optId(),
  summary: optText(4000),
  notes: optText(8000),
});

/** pos1..pos10 → ordered standings; blanks are unknown positions, not gaps to fill. */
export const planStandingsSchema = z
  .object(Object.fromEntries(Array.from({ length: PLAN_POSITIONS }, (_, i) => [`pos${i + 1}`, optId()])) as Record<string, ReturnType<typeof optId>>)
  .transform((v, ctx) => {
    const rows: { position: number; personId: string }[] = [];
    const seen = new Set<string>();
    for (let i = 1; i <= PLAN_POSITIONS; i++) {
      const id = v[`pos${i}`] as string | null;
      if (!id) continue;
      if (seen.has(id)) {
        ctx.addIssue({ code: "custom", message: "This driver is already placed above", path: [`pos${i}`] });
        return z.NEVER;
      }
      seen.add(id);
      rows.push({ position: i, personId: id });
    }
    return rows;
  });

export const planItemSchema = z
  .object({
    kind: enumField(CANON_ENUMS.planItemKind),
    /** Blank = the premier (Cup) series. */
    seriesId: optId(),
    title: optText(200),
    description: optText(4000),
    personId: optId(),
    person2Id: optId(),
    teamId: optId(),
    manufacturerId: optId(),
    trackId: optId(),
    raceId: optId(),
    divergenceNoteId: optId(),
    storylineId: optId(),
  })
  .refine((v) => v.title || v.storylineId || v.personId || v.teamId || v.manufacturerId || v.trackId || v.raceId, {
    message: "Give a title or link a record",
    path: ["title"],
  });

export const researchSchema = z
  .object({
    kind: enumField(CANON_ENUMS.researchKind),
    title: reqText(300),
    publisher: optText(200),
    author: optText(200),
    published: partialDateField(),
    url: optText(1000),
    supports: optText(8000),
    confidence: enumField(CANON_ENUMS.confidence),
    seasonYear: optYear(),
    raceId: optId(),
    personId: optId(),
    teamId: optId(),
    manufacturerId: optId(),
    trackId: optId(),
    divergenceNoteId: optId(),
    /** Simulation Center: the driver relationship this source supports. */
    driverRelationshipId: optId(),
  })
  .refine((v) => !v.url || /^https?:\/\/\S+$/i.test(v.url), { message: "Must be an http(s) address", path: ["url"] })
  .refine((v) => v.kind !== "NOTE" || v.confidence !== "VERIFIED", {
    message: "A research note is not a source; it cannot be marked verified",
    path: ["confidence"],
  });

export const exceptionSchema = z.object({
  findingKey: reqText(500),
  reason: reqText(2000),
  divergenceNoteId: optId(),
});

export const decisionSchema = z.object({
  decision: enumField(CANON_ENUMS.decision),
  decisionNote: optText(2000),
});

export const completeSeasonSchema = z.object({
  completionNote: optText(2000),
  lock: checkbox(),
});

export const reasonSchema = z.object({ reason: reqText(2000) });

export const linkSchema = z.object({ ref: reqText(200) });

export const storylineSchema = z
  .object({
    kind: enumField(CANON_ENUMS.storylineKind),
    title: reqText(200),
    summary: optText(4000),
    notes: optText(8000),
    startYear: optYear(),
    endYear: optYear(),
  })
  .refine((v) => v.startYear != null, { message: "Required", path: ["startYear"] })
  .refine((v) => v.endYear == null || v.startYear == null || v.endYear >= v.startYear, { message: "Cannot end before it starts", path: ["endYear"] })
  .transform((v) => ({ ...v, startYear: v.startYear! }));

export const storylineLinkSchema = z.object({ ref: reqText(200), role: optText(80) });

export const storylineBeatSchema = z.object({
  year: optYear().refine((v) => v != null, "Required").transform((v) => v!),
  title: reqText(200),
  description: optText(4000),
  /** race:YEAR/slug or document:slug — the race or text that documents it. */
  ref: optText(200),
  divergenceNoteId: optId(),
  timelineEventId: optId(),
});
