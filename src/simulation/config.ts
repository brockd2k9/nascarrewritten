import { z } from "zod";

/**
 * A simulation's configuration, as the administrator gives it. Stored on the
 * run beside the snapshot of inputs it produced.
 */

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : typeof v === "string" ? v.trim() : v);
const optNum = (min: number, max: number) =>
  z.preprocess((v) => {
    const b = blank(v);
    return b == null ? null : Number(b);
  }, z.number({ error: "Must be a number" }).min(min).max(max).nullable().default(null));
const optInt = (min: number, max: number) =>
  z.preprocess((v) => {
    const b = blank(v);
    return b == null ? null : Number(b);
  }, z.number({ error: "Must be a whole number" }).int("Must be a whole number").min(min).max(max).nullable().default(null));
const optStr = (max = 200) => z.preprocess(blank, z.string().max(max).nullable().default(null));
const optEnum = <const T extends readonly [string, ...string[]]>(v: T) => z.preprocess(blank, z.enum(v).nullable().default(null));

export const conditionsSchema = z.object({
  temperatureF: optInt(-20, 130),
  precipitation: optEnum(["NONE", "LIGHT", "HEAVY"]),
  trackCondition: optEnum(["DRY", "DUSTY", "DAMP", "WET"]),
  visibility: optEnum(["GOOD", "REDUCED", "POOR"]),
  wind: optEnum(["CALM", "BREEZY", "WINDY"]),
});

/** Seeds are free text (letters, digits, dashes); blank = generate one. */
const seedField = z.preprocess(blank, z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/, "Letters, digits, - and _ only (max 64)").nullable().default(null));

export const raceRunConfigSchema = z
  .object({
    type: z.literal("RACE"),
    /** Archive race the configuration comes from (track, laps, entry list). */
    raceId: optStr(40),
    /** Custom configuration (when no archive race is given). */
    year: optInt(1948, 2200),
    layoutId: optStr(40),
    name: optStr(200),
    round: optInt(1, 100),
    scheduledLaps: optInt(1, 2000),
    /** Participants: lines "driver-slug | team-slug | car | make-slug" (blank = the archive race's entry list). */
    participants: optStr(20000),
    maxStarters: optInt(1, 200),
    pointsSystemId: optStr(40),
    seed: seedField,
    conditions: conditionsSchema,
    /** Reference pole speed for time trials, mph (blank = from the archive's recorded speeds, if any). */
    referenceSpeedMph: optNum(5, 300),
    submissionKey: optStr(64),
  })
  .superRefine((v, ctx) => {
    if (!v.raceId) {
      if (!v.year) ctx.addIssue({ code: "custom", path: ["year"], message: "Give the season, or choose an archive race" });
      if (!v.layoutId) ctx.addIssue({ code: "custom", path: ["layoutId"], message: "Choose a track layout, or an archive race" });
      if (!v.scheduledLaps) ctx.addIssue({ code: "custom", path: ["scheduledLaps"], message: "Give the scheduled laps" });
      if (!v.participants) ctx.addIssue({ code: "custom", path: ["participants"], message: "List the participants, or choose an archive race" });
    }
  });

export const seasonRunConfigSchema = z.object({
  type: z.literal("SEASON"),
  /** The season record whose races (in order) form the schedule. */
  seasonId: z.string().min(1, "Choose a season"),
  /** Blank = each race's own entry list. */
  participants: optStr(20000),
  maxStarters: optInt(1, 200),
  pointsSystemId: optStr(40),
  seed: seedField,
  /** Only the first N races of the schedule (blank = all). */
  raceLimit: optInt(1, 100),
  submissionKey: optStr(64),
});

export const runConfigSchema = z.discriminatedUnion("type", [raceRunConfigSchema, seasonRunConfigSchema]);
export type RaceRunConfig = z.infer<typeof raceRunConfigSchema>;
export type SeasonRunConfig = z.infer<typeof seasonRunConfigSchema>;
export type RunConfig = z.infer<typeof runConfigSchema>;

export interface ParticipantLine {
  line: number;
  driver: string;
  team: string | null;
  car: string | null;
  make: string | null;
}

/** "driver-slug | team-slug | 22 | make-slug" — everything after the driver may be blank. */
export function parseParticipants(text: string): { rows: ParticipantLine[]; errors: string[] } {
  const rows: ParticipantLine[] = [];
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const parts = line.split("|").map((p) => p.trim());
    if (parts.length > 4) errors.push(`Line ${i + 1}: at most four fields (driver | team | car | make).`);
    const [driver, team, car, make] = parts;
    if (!driver) {
      errors.push(`Line ${i + 1}: a driver is required.`);
      return;
    }
    rows.push({ line: i + 1, driver: driver.replace(/^driver:/, ""), team: team ? team.replace(/^team:/, "") : null, car: car || null, make: make ? make.replace(/^(manufacturer|make):/, "") : null });
  });
  return { rows, errors };
}
