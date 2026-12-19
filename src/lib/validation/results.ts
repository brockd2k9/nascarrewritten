import { z } from "zod";
import { checkbox, optDecimal, optId, optInt, optText, reqText } from "./form";

/**
 * Validation for the results grid and the race-day detail editors. All
 * fields accept "" as unknown (null). Nothing is required except what makes
 * a row identifiable — incomplete history is normal.
 */

export const RESULT_STATUSES = ["FINISHED", "DNF", "DID_NOT_QUALIFY", "WITHDRAWN", "DID_NOT_START", "DISQUALIFIED", "STARTED", "UNKNOWN"] as const;
export type ResultStatus = (typeof RESULT_STATUSES)[number];

export const STATUS_LABELS: Record<ResultStatus, string> = {
  FINISHED: "Finished (running)",
  DNF: "DNF",
  DID_NOT_QUALIFY: "DNQ",
  WITHDRAWN: "Withdrawn",
  DID_NOT_START: "DNS",
  DISQUALIFIED: "Disqualified",
  STARTED: "Started — status unknown",
  UNKNOWN: "Unknown",
};

export const STATUS_SHORT: Record<ResultStatus, string> = {
  FINISHED: "Running",
  DNF: "DNF",
  DID_NOT_QUALIFY: "DNQ",
  WITHDRAWN: "WD",
  DID_NOT_START: "DNS",
  DISQUALIFIED: "DQ",
  STARTED: "Started",
  UNKNOWN: "Unknown",
};

export const NON_STARTER_STATUSES: ReadonlySet<string> = new Set(["DID_NOT_QUALIFY", "WITHDRAWN", "DID_NOT_START"]);

export const resultRowSchema = z
  .object({
    id: optId(),
    finishPosition: optInt(1, 999),
    startPosition: optInt(1, 999),
    qualifyingPosition: optInt(1, 999),
    driverId: optId(),
    recordedDriverName: optText(120),
    substituteForId: optId(),
    carNumber: optText(8),
    teamId: optId(),
    manufacturerId: optId(),
    carModelId: optId(),
    crewChiefId: optId(),
    sponsor: optText(160),
    qualifyingSpeedMph: optDecimal(3),
    lapsCompleted: optInt(0, 100000),
    lapsLed: optInt(0, 100000),
    /** Led ≥ 1 lap when the count is unknown: "yes" / "no" / "" (not documented). */
    ledLap: z
      .enum(["", "yes", "no"])
      .optional()
      .transform((v) => (v === "yes" ? true : v === "no" ? false : null)),
    entryOutcome: z.enum(RESULT_STATUSES, { error: "Choose a status" }),
    finishStatusText: optText(80),
    prizeMoney: optDecimal(2),
    pointsEligible: checkbox(),
    notes: optText(2000),
  })
  .superRefine((r, ctx) => {
    if (!r.driverId && !r.recordedDriverName)
      ctx.addIssue({ code: "custom", path: ["driverId"], message: "Choose a driver, or type the name as the source records it" });
    if (NON_STARTER_STATUSES.has(r.entryOutcome)) {
      for (const f of ["startPosition", "finishPosition", "lapsCompleted", "lapsLed"] as const)
        if (r[f] !== null) ctx.addIssue({ code: "custom", path: [f], message: `${STATUS_SHORT[r.entryOutcome]} cars have no ${f.replace(/([A-Z])/g, " $1").toLowerCase()}` });
    }
    if (r.lapsLed !== null && r.ledLap !== null && r.ledLap !== r.lapsLed > 0)
      ctx.addIssue({ code: "custom", path: ["ledLap"], message: "Disagrees with the laps-led count — clear one" });
    if (NON_STARTER_STATUSES.has(r.entryOutcome) && r.ledLap === true)
      ctx.addIssue({ code: "custom", path: ["ledLap"], message: "A non-starter cannot lead a lap" });
    if (r.lapsLed !== null && r.lapsCompleted !== null && r.lapsLed > r.lapsCompleted)
      ctx.addIssue({ code: "custom", path: ["lapsLed"], message: "Cannot lead more laps than completed" });
    if (r.substituteForId && r.substituteForId === r.driverId)
      ctx.addIssue({ code: "custom", path: ["substituteForId"], message: "A driver cannot substitute for himself" });
  });

export type ResultRow = z.infer<typeof resultRowSchema>;

export const reliefSchema = z
  .object({
    entryId: reqText(40),
    personId: reqText(40),
    fromLap: optInt(0, 100000),
    toLap: optInt(0, 100000),
    lapsDriven: optInt(0, 100000),
    notes: optText(1000),
  })
  .refine((r) => r.fromLap === null || r.toLap === null || r.toLap >= r.fromLap, { path: ["toLap"], message: "Must be after the first lap" });

export const quickPersonSchema = z.object({
  firstName: reqText(60),
  lastName: reqText(60),
});

export const quickTeamSchema = z.object({ name: reqText(120) });

// ── Race-day details ──

export const POLE_METHODS = ["QUALIFYING", "POINTS", "DRAW", "OTHER"] as const;
export const POLE_METHOD_LABELS: Record<(typeof POLE_METHODS)[number], string> = {
  QUALIFYING: "Won in qualifying (earns the pole bonus)",
  POINTS: "Set by points — no bonus",
  DRAW: "Set by draw — no bonus",
  OTHER: "Other — no bonus",
};

export const WEATHER_OUTCOMES = ["AS_SCHEDULED", "DELAYED", "SHORTENED", "DELAYED_AND_SHORTENED", "POSTPONED", "CANCELLED", "OTHER"] as const;
export const WEATHER_LABELS: Record<(typeof WEATHER_OUTCOMES)[number], string> = {
  AS_SCHEDULED: "Completed as scheduled",
  DELAYED: "Delayed (full distance)",
  SHORTENED: "Shortened",
  DELAYED_AND_SHORTENED: "Delayed and shortened",
  POSTPONED: "Postponed",
  CANCELLED: "Cancelled",
  OTHER: "Other",
};

const optEnumOf = <const T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess((v) => (v === "" || v === undefined ? null : v), z.enum(values).nullable().default(null));

export const raceDaySchema = z.object({
  // weather
  weatherOutcome: optEnumOf(WEATHER_OUTCOMES),
  weather: optText(300),
  rain: z.preprocess((v) => (v === "yes" ? true : v === "no" ? false : null), z.boolean().nullable()),
  trackConditions: optText(200),
  temperatureF: z.preprocess((v) => (v === "" || v === undefined || v === null ? null : Number(v)), z.number().int().min(-40).max(140).nullable()),
  originalDate: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").nullable()),
  shortenedReason: optText(300),
  weatherDelayCount: optInt(0, 50),
  weatherDelayMinutes: optInt(0, 10000),
  weatherNotes: optText(2000),
  // running order summary
  cautions: optInt(0, 500),
  cautionLaps: optInt(0, 100000),
  leaders: optInt(0, 200),
  leadChanges: optInt(0, 1000),
  marginOfVictory: optText(80),
  marginLaps: optInt(0, 10000),
  marginSeconds: optDecimal(3),
  // pole and fastest lap
  poleEntryId: optId(),
  poleNotAwarded: checkbox(),
  poleMethod: z.enum(POLE_METHODS).default("QUALIFYING"),
  mostLapsLedEntryId: optId(),
  lapLeadersComplete: checkbox(),
  fastestLapEntryId: optId(),
  fastestLapTimeSec: optDecimal(3),
  fastestLapSpeedMph: optDecimal(3),
  fastestLapNumber: optInt(1, 100000),
});

export const cautionRowSchema = z
  .object({
    id: optId(),
    startLap: optInt(0, 100000),
    greenLap: optInt(0, 100000),
    laps: optInt(0, 100000),
    reason: optText(200),
    notes: optText(1000),
    involved: z.array(z.string()).default([]),
  })
  .refine((r) => r.startLap === null || r.greenLap === null || r.greenLap >= r.startLap, { path: ["greenLap"], message: "Green flag must come after the caution" });

export const redFlagRowSchema = z
  .object({
    id: optId(),
    lap: optInt(0, 100000),
    reason: optText(200),
    durationMinutes: optInt(0, 10000),
    startedAt: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().nullable()),
    resumedAt: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().nullable()),
    notes: optText(1000),
  })
  .refine((r) => !r.startedAt || !r.resumedAt || r.resumedAt >= r.startedAt, { path: ["resumedAt"], message: "Must be after the stoppage began" });

export const delayRowSchema = z
  .object({
    id: optId(),
    lap: optInt(0, 100000),
    durationMinutes: optInt(0, 10000),
    startedAt: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().nullable()),
    resumedAt: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().nullable()),
    reason: optText(200),
    notes: optText(1000),
  })
  .refine((r) => !r.startedAt || !r.resumedAt || r.resumedAt >= r.startedAt, { path: ["resumedAt"], message: "Must be after the delay began" });

export const DATA_STATUS_VALUES = ["VERIFIED", "PROVISIONAL", "INCOMPLETE", "UNKNOWN"] as const;
export const DATA_STATUS_LABELS: Record<(typeof DATA_STATUS_VALUES)[number], string> = {
  VERIFIED: "Verified",
  PROVISIONAL: "Provisional",
  INCOMPLETE: "Incomplete",
  UNKNOWN: "Unknown",
};
export const DATA_CATEGORY_LABELS = {
  RESULTS: "Results",
  QUALIFYING: "Qualifying & pole",
  LAPS_LED: "Laps led & leaders",
  CAUTIONS: "Cautions",
  RED_FLAGS: "Red flags",
  WEATHER: "Weather",
  FASTEST_LAP: "Fastest lap",
  PRIZE_MONEY: "Prize money",
} as const;

export const adjustmentSchema = z
  .object({
    championship: z.enum(["DRIVER", "OWNER"]),
    personId: optId(),
    teamId: optId(),
    carNumber: optText(8),
    raceId: optId(),
    delta: z.preprocess((v) => (v === "" || v === undefined ? undefined : Number(v)), z.number({ error: "Required" }).int("Whole points only").refine((n) => n !== 0, "Cannot be zero")),
    reason: reqText(2000),
  })
  .superRefine((a, ctx) => {
    if (a.championship === "DRIVER" && !a.personId) ctx.addIssue({ code: "custom", path: ["personId"], message: "Choose the driver" });
    if (a.championship === "OWNER" && !a.teamId) ctx.addIssue({ code: "custom", path: ["teamId"], message: "Choose the team" });
    if (a.championship === "OWNER" && !a.carNumber) ctx.addIssue({ code: "custom", path: ["carNumber"], message: "Owner points are per car: enter the car number" });
  });
