import { z } from "zod";
import { ERA_SETTINGS, type EraSettings } from "@/simulation/era";
import { checkbox, enumField, optId, optInt, optText, reqInt, reqText } from "./form";

/** Form schemas for the Simulation Center (HTML forms → domain inputs). Blank = unknown, never 0. */

export const ratingFormSchema = z.object({
  attribute: reqText(60),
  value: reqInt(1, 100),
  seasonFrom: reqInt(1948, 2200),
  seasonTo: optInt(1948, 2200),
  basis: enumField(["DOCUMENTED", "ESTIMATED", "ALTERNATE_HISTORY"] as const),
  explanation: optText(2000),
  researchId: optId(),
});

const RELATIONSHIP_TYPES = ["RIVALRY", "RESPECTFUL_RIVALRY", "PERSONAL_FEUD", "TEAMMATES", "FORMER_TEAMMATES", "FRIENDS", "MENTORSHIP", "PROFESSIONAL_RESPECT", "COMPETITIVE_TENSION", "OTHER"] as const;
export const relationshipFormSchema = z.object({
  driverAId: reqText(40),
  driverBId: reqText(40),
  type: enumField(RELATIONSHIP_TYPES),
  customType: optText(100),
  mutual: checkbox(),
  intensity: optInt(1, 100),
  respect: optInt(1, 100),
  tension: optInt(1, 100),
  startYear: reqInt(1948, 2200),
  endYear: optInt(1948, 2200),
  basis: enumField(["RESEARCHED", "ALTERNATE_HISTORY"] as const),
  notes: optText(8000),
  storylineId: optId(),
});

const signedInt = (min: number, max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? 0 : Number(v)), z.number({ error: "Must be a whole number" }).int().min(min).max(max));

export const relationshipEventFormSchema = z.object({
  year: reqInt(1948, 2200),
  title: reqText(300),
  description: optText(4000),
  tensionDelta: signedInt(-50, 50),
  respectDelta: signedInt(-50, 50),
  basis: enumField(["RESEARCHED", "ALTERNATE_HISTORY"] as const),
  raceId: optId(),
});

export const relationshipDecisionSchema = z.object({
  decision: enumField(["APPROVED", "REJECTED"] as const),
  note: optText(4000),
});

export const relationshipStatusSchema = z.object({
  status: enumField(["ACTIVE", "DORMANT", "RESOLVED"] as const),
  reason: optText(2000),
});

/** Era form: one set of fields per setting (value, basis, note). Blank value = unknown (not stored). */
export const eraFormSchema = z
  .object({ name: reqText(200), startYear: reqInt(1948, 2200), endYear: reqInt(1948, 2200), notes: optText(8000) })
  .catchall(z.unknown())
  .transform((v, ctx) => {
    const settings: EraSettings = {};
    for (const def of ERA_SETTINGS) {
      const raw = v[`s_${def.key}`];
      const str = typeof raw === "string" ? raw.trim() : "";
      if (!str) continue;
      let value: number | string | boolean;
      if (def.kind === "scale" || def.kind === "number") {
        value = Number(str);
        if (!Number.isFinite(value)) {
          ctx.addIssue({ code: "custom", path: [`s_${def.key}`], message: "Must be a number" });
          continue;
        }
      } else if (def.kind === "boolean") value = str === "yes";
      else value = str;
      const basis = String(v[`b_${def.key}`] ?? "ESTIMATED") as "DOCUMENTED" | "ESTIMATED" | "ALTERNATE_HISTORY";
      const note = typeof v[`n_${def.key}`] === "string" && (v[`n_${def.key}`] as string).trim() ? (v[`n_${def.key}`] as string).trim() : null;
      settings[def.key] = { value, basis, note };
    }
    return { name: v.name, startYear: v.startYear, endYear: v.endYear, notes: v.notes, settings };
  });

const CONSEQUENCE_KINDS = ["RELATIONSHIP_CHANGE", "NEW_RELATIONSHIP", "RATING_CHANGE", "DRIVER_TEAM_CHANGE", "DRIVER_RETIREMENT", "TEAM_ENTRY", "TEAM_CLOSURE", "MANUFACTURER_CHANGE", "CHAMPIONSHIP_IMPACT", "DISCIPLINARY", "STORYLINE_BEAT", "SAFETY_MEASURE", "TEAM_SALE", "SPONSORSHIP", "RULE_CHANGE", "TRACK_CHANGE", "CREW_CHIEF_CHANGE", "OTHER"] as const;

const yearsList = z.preprocess(
  (v) =>
    String(v ?? "")
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number),
  z.array(z.number({ error: "Years only" }).int("Years only").min(1948).max(2200)).min(1, "Name at least one season"),
);
const jsonObject = z.preprocess((v, ctx) => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    ctx.addIssue({ code: "custom", message: "Not valid JSON" });
    return z.NEVER;
  }
}, z.record(z.string(), z.unknown()).nullable());

export const consequenceEditFormSchema = z.object({
  title: reqText(300),
  whatHappened: reqText(8000),
  rationale: reqText(8000),
  immediateEffects: optText(8000),
  futureEffects: optText(8000),
  editorialNotes: optText(8000),
  affectedYears: yearsList,
  payload: jsonObject,
});

export const consequenceNewFormSchema = consequenceEditFormSchema.extend({
  kind: enumField(CONSEQUENCE_KINDS),
  personId: optId(),
  person2Id: optId(),
});

export const consequenceDecisionSchema = z.object({
  action: enumField(["APPROVE", "REJECT", "DEFER", "REQUEST_RESEARCH"] as const),
  note: optText(4000),
});

export const runDecisionSchema = z.object({
  decision: enumField(["APPROVED", "REJECTED"] as const),
  note: optText(4000),
  /** Approving a run with a fatal accident needs this ticked. */
  confirmDeaths: z.preprocess((v) => v === "on" || v === true || v === "true", z.boolean()).default(false),
});

export const noteSchema = z.object({ note: optText(4000) });

export const sillySeasonRunSchema = z.object({ seed: optText(60) });

export const ownMoveSchema = z.object({
  move: enumField(["SWAP", "SEAT", "ADD", "RACES", "SIT_OUT", "RETIRE", "WITHDRAW_TEAM", "SELL", "CLOSE", "SPONSOR_JOIN", "SPONSOR_LEAVE", "MAKE_ENTER", "MAKE_WITHDRAW", "RULE_MAKE_LIMIT", "RULE_PARITY", "RULE_POINTS", "TRACK_JOIN", "TRACK_LEAVE", "CREW_CHIEF_MOVE", "TEAM_MAKE_SWITCH"] as const),
  driverId: optId(),
  otherDriverId: optId(),
  teamId: optId(),
  carNumber: optText(10),
  races: optInt(1, 100),
  sponsorId: optId(),
  manufacturerId: optId(),
  pointsSystemId: optId(),
  trackId: optId(),
  raceDate: optText(10),
  laps: optInt(1, 2000),
  raceName: optText(200),
  crewChiefId: optId(),
  reason: reqText(8000),
});

export const sponsorSchema = z.object({
  name: reqText(120),
  industry: optText(120),
  firstYear: z.coerce.number().int().min(1900).max(2100),
  lastYear: z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().int().min(1900).max(2100).nullable()),
  source: optText(2000),
  notes: optText(4000),
});

export const tenureSchema = z.object({
  personId: z.string().min(1, "Choose the crew chief."),
  teamId: z.string().min(1, "Choose the team."),
  startYear: z.coerce.number().int().min(1900).max(2100),
  endYear: z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().int().min(1900).max(2100).nullable()),
  source: optText(2000),
});
export const tenureYearsSchema = tenureSchema.omit({ personId: true, teamId: true });

export const rippleDecisionSchema = z.object({
  option: reqText(200),
  note: optText(4000),
});

export const personLinkSchema = z.object({
  personAId: z.string().min(1, "Choose the first person."),
  type: enumField(["PARENT_OF", "SIBLING_OF", "SPOUSE_OF"] as const),
  personBId: z.string().min(1, "Choose the second person."),
  source: optText(2000),
});
