import { z } from "zod";
import {
  AliasType,
  CanonStatus,
  CrownJewel,
  ContentKind,
  OwnershipRole,
  PersonRole,
  RaceStatus,
  RaceType,
  SeasonStatus,
  TimelineEventType,
  TrackShape,
  TrackSurface,
} from "@/generated/prisma/enums";
import {
  checkbox,
  enumField,
  optDate,
  optDecimal,
  optEnum,
  optId,
  optInt,
  optText,
  optYear,
  reqInt,
  reqText,
  slugField,
} from "./form";
import { durationField, partialDateField } from "./partial-date";
import { TIEBREAKERS } from "./points";

const vals = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];

export const ENUMS = {
  canon: vals(CanonStatus),
  seasonStatus: vals(SeasonStatus),
  raceType: vals(RaceType),
  crownJewel: vals(CrownJewel),
  raceStatus: vals(RaceStatus),
  surface: vals(TrackSurface),
  shape: vals(TrackShape),
  personRole: vals(PersonRole),
  aliasType: vals(AliasType),
  timelineType: vals(TimelineEventType),
  ownershipRole: vals(OwnershipRole),
  contentKind: vals(ContentKind),
};

const yearOrder = <T extends { startYear?: number | null; endYear?: number | null }>(v: T) =>
  v.startYear == null || v.endYear == null || v.endYear >= v.startYear;
const yearOrderMsg = { message: "End year must not be before start year", path: ["endYear"] };

// ── Universe ──
export const universeSchema = z.object({
  currentDate: optDate().refine((v) => v !== null, "Required"),
  siteTitle: reqText(120),
  tagline: optText(200),
});

// ── Series ──
export const seriesSchema = z.object({
  slug: slugField(),
  name: reqText(120),
  shortName: optText(60),
  isPremier: checkbox(),
  description: optText(4000),
  sortOrder: optInt(0, 1000),
});

export const seriesNameSchema = z
  .object({ seriesId: reqText(), name: reqText(120), startYear: reqInt(1900, 2200), endYear: optYear(), notes: optText(500) })
  .refine(yearOrder, yearOrderMsg);

// ── Seasons ──
export const seasonSchema = z
  .object({
    seriesId: reqText(),
    year: reqInt(1900, 2200),
    status: enumField(ENUMS.seasonStatus),
    isLocked: checkbox(),
    lockReason: optText(500),
    driverPointsSystemId: optId(),
    ownerPointsSystemId: optId(),
    scheduledRaceCount: optInt(0, 200),
    notes: optText(4000),
    canonStatus: enumField(ENUMS.canon),
  })
  .refine((v) => !v.isLocked || !!v.lockReason, { message: "A locked season needs a lock reason", path: ["lockReason"] });

// ── Points systems ──
export const pointsSystemFormSchema = z.object({
  slug: slugField(),
  name: reqText(120),
  description: optText(4000),
  /** Each rule component is optional; blank / 0 means "not part of this system". */
  positions: optText(4000),
  beyondTable: optInt(0, 100000),
  distanceBasis: z.enum(["SCHEDULED", "ACTUAL"]).default("SCHEDULED"),
  distanceBands: optText(8000),
  perLap: optDecimal(3),
  startBonus: optInt(0, 100000),
  winBonus: optInt(0, 100000),
  ledLapBonus: optInt(0, 100000),
  mostLapsLedBonus: optInt(0, 100000),
  poleBonus: optInt(0, 100000),
  qualifyingPositions: optText(4000),
  disqualifiedEarnPoints: checkbox(),
  rounding: z.enum(["NONE", "ROUND", "FLOOR"]).default("NONE"),
  zeroFloor: z.enum(["NONE", "RUNNING", "FINAL"]).default("NONE"),
  tiebreakers: z.array(z.enum(TIEBREAKERS)).default([]),
});

// ── Tracks ──
export const trackSchema = z
  .object({
    slug: slugField(),
    name: reqText(120),
    city: optText(80),
    state: optText(40),
    country: optText(60),
    openedYear: optYear(),
    closedYear: optYear(),
    notes: optText(4000),
    canonStatus: enumField(ENUMS.canon),
  })
  .refine((v) => v.openedYear == null || v.closedYear == null || v.closedYear >= v.openedYear, {
    message: "Closed year must not be before opened year",
    path: ["closedYear"],
  });

export const trackNameSchema = z
  .object({ trackId: reqText(), name: reqText(120), startYear: optYear(), endYear: optYear() })
  .refine(yearOrder, yearOrderMsg);

export const trackLayoutSchema = z
  .object({
    trackId: reqText(),
    name: reqText(120),
    lengthMiles: optDecimal(3),
    surface: enumField(ENUMS.surface),
    shape: enumField(ENUMS.shape),
    banking: optText(120),
    validFrom: optYear(),
    validTo: optYear(),
    notes: optText(2000),
  })
  .refine((v) => v.validFrom == null || v.validTo == null || v.validTo >= v.validFrom, {
    message: "Must not be before 'valid from'",
    path: ["validTo"],
  });

// ── People ──
export const personSchema = z
  .object({
    slug: slugField(),
    firstName: reqText(60),
    middleName: optText(60),
    lastName: reqText(60),
    suffix: optText(10),
    nickname: optText(60),
    roles: z.array(z.enum(ENUMS.personRole)).default([]),
    birth: partialDateField(),
    birthPlace: optText(120),
    death: partialDateField(),
    deathPlace: optText(120),
    hometown: optText(120),
    nationality: optText(60),
    debutYear: optYear(),
    notes: optText(4000),
    isPublic: checkbox(),
    canonStatus: enumField(ENUMS.canon),
  })
  .refine((v) => !v.birth || !v.death || v.death.date >= v.birth.date, {
    message: "Death date cannot be before birth date",
    path: ["death"],
  })
  .refine((v) => v.debutYear == null || !v.birth || v.debutYear > v.birth.date.getUTCFullYear(), {
    message: "Debut year must be after the birth year",
    path: ["debutYear"],
  });

export const personAliasSchema = z.object({
  personId: reqText(),
  alias: reqText(120),
  type: enumField(ENUMS.aliasType),
});

export const timelineEventSchema = z.object({
  personId: reqText(),
  when: partialDateField(),
  type: enumField(ENUMS.timelineType),
  title: reqText(200),
  description: optText(4000),
  isPublic: checkbox(),
});

// ── Teams ──
export const teamSchema = z
  .object({
    slug: slugField(),
    name: reqText(120),
    foundedYear: optYear(),
    closedYear: optYear(),
    baseLocation: optText(120),
    notes: optText(4000),
    canonStatus: enumField(ENUMS.canon),
  })
  .refine((v) => v.foundedYear == null || v.closedYear == null || v.closedYear >= v.foundedYear, {
    message: "Closed year must not be before founded year",
    path: ["closedYear"],
  });

export const teamNameSchema = z
  .object({ teamId: reqText(), name: reqText(120), startYear: optYear(), endYear: optYear() })
  .refine(yearOrder, yearOrderMsg);

export const ownershipSchema = z
  .object({
    teamId: reqText(),
    personId: reqText(),
    role: enumField(ENUMS.ownershipRole),
    start: partialDateField(),
    end: partialDateField(),
    sharePercent: optDecimal(2),
    notes: optText(1000),
  })
  .refine((v) => !v.start || !v.end || v.end.date >= v.start.date, { message: "End must not be before start", path: ["end"] })
  .refine((v) => v.sharePercent === null || (Number(v.sharePercent) > 0 && Number(v.sharePercent) <= 100), {
    message: "Share must be between 0 and 100",
    path: ["sharePercent"],
  });

// ── Manufacturers ──
export const manufacturerSchema = z
  .object({
    slug: slugField(),
    name: reqText(80),
    country: optText(60),
    /** First and last premier-series seasons the make took part in (canon). Blank = not established. */
    firstYear: optYear(),
    lastYear: optYear(),
    notes: optText(4000),
  })
  .refine((v) => v.firstYear == null || v.lastYear == null || v.lastYear >= v.firstYear, {
    message: "Last year must not be before first year",
    path: ["lastYear"],
  });

export const carModelSchema = z
  .object({ manufacturerId: reqText(), name: reqText(80), firstYear: optYear(), lastYear: optYear(), notes: optText(1000) })
  .refine((v) => v.firstYear == null || v.lastYear == null || v.lastYear >= v.firstYear, {
    message: "Last year must not be before first year",
    path: ["lastYear"],
  });

// ── Races ──
export const raceSchema = z
  .object({
    seasonId: reqText(),
    round: optInt(1, 200),
    sequence: reqInt(1, 500),
    slug: slugField(),
    name: reqText(160),
    when: partialDateField(),
    trackId: reqText(),
    layoutId: optId(),
    type: enumField(ENUMS.raceType),
    crownJewel: optEnum(ENUMS.crownJewel),
    status: enumField(ENUMS.raceStatus),
    countsForPoints: checkbox(),
    countsForWins: checkbox(),
    countsForStats: checkbox(),
    pointsSystemOverrideId: optId(),
    scheduledLaps: optInt(1, 10000),
    scheduledDistanceMiles: optDecimal(2),
    actualLaps: optInt(0, 10000),
    actualDistanceMiles: optDecimal(2),
    averageSpeedMph: optDecimal(3),
    duration: durationField(),
    attendance: optInt(0, 10_000_000),
    totalPurse: optDecimal(2),
    notes: optText(4000),
    canonStatus: enumField(ENUMS.canon),
  })
  .refine((v) => !v.countsForPoints || v.round !== null, {
    message: "A points race needs a round number",
    path: ["round"],
  })
  .refine((v) => v.actualLaps === null || v.scheduledLaps === null || v.actualLaps <= v.scheduledLaps || !!v.notes, {
    message: "Actual laps exceed scheduled laps — explain in notes if this is correct",
    path: ["actualLaps"],
  });

// ── Content ──
export const contentDocumentSchema = z.object({
  kind: enumField(ENUMS.contentKind),
  title: reqText(200),
  slug: slugField(),
  inUniverseDate: optDate(),
  targetId: optId(),
});

export const revisionSchema = z.object({
  body: z.preprocess((v) => (typeof v === "string" ? v : ""), z.string().max(200_000)),
  summary: optText(300),
});

// ── Divergence ledger ──
export const divergenceSchema = z.object({
  title: reqText(200),
  year: optYear(),
  entityType: optText(40),
  entityId: optText(60),
  realWorldOutcome: optText(4000),
  alternateOutcome: reqText(4000),
  rationale: optText(4000),
  consequences: optText(4000),
  longTermConsequences: optText(4000),
  affectedYears: yearListField(),
  status: enumField(ENUMS.canon),
});

/** "1949, 1951-1953" → [1949, 1951, 1952, 1953]. Blank = none. */
export function parseYearList(raw: string): number[] | string {
  const out = new Set<number>();
  for (const part of raw.split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d{4})(?:-(\d{4}))?$/);
    if (!m) return `"${part}" is not a year or a range like 1951-1953`;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (b < a || b - a > 60) return `"${part}" is not a valid range`;
    for (let y = a; y <= b; y++) out.add(y);
  }
  return [...out].sort((x, y) => x - y);
}

function yearListField() {
  return z
    .union([z.string(), z.undefined()])
    .transform((v, ctx) => {
      const r = parseYearList(v ?? "");
      if (typeof r === "string") {
        ctx.addIssue({ code: "custom", message: r });
        return z.NEVER;
      }
      return r;
    });
}

/** Formats a year list back into compact ranges for display and form defaults. */
export function formatYearList(years: readonly number[]): string {
  const ys = [...new Set(years)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < ys.length; ) {
    let j = i;
    while (j + 1 < ys.length && ys[j + 1] === ys[j]! + 1) j++;
    parts.push(j > i ? `${ys[i]}-${ys[j]}` : String(ys[i]));
    i = j + 1;
  }
  return parts.join(", ");
}
