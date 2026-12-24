import { z } from "zod";

/**
 * The simulation attribute catalog. Every rating is 1–100 where 50 is an
 * ordinary competitor of the era (or an ordinary team, make or track). A
 * subject without a rating for an attribute is UNKNOWN: the engine then uses
 * the neutral value 50 and records that as a simulation assumption. Unknown
 * is never zero and is never written back as a rating.
 */

export type SubjectType = "DRIVER" | "TEAM" | "MANUFACTURER" | "TRACK_LAYOUT";
export type Basis = "DOCUMENTED" | "ESTIMATED" | "ALTERNATE_HISTORY";

export interface AttributeDef {
  key: string;
  subject: SubjectType;
  group: string;
  label: string;
  /** What 1 and 100 mean. */
  definition: string;
  /** Used by model version sim-1 (others are recorded for later models). */
  used: boolean;
}

const d = (subject: SubjectType, group: string, key: string, label: string, definition: string, used = true): AttributeDef => ({ key, subject, group, label, definition, used });

export const ATTRIBUTES: readonly AttributeDef[] = [
  // ── Driver: driving ability
  d("DRIVER", "Driving ability", "rawSpeed", "Raw speed", "Outright pace when the car allows it. 50 = an ordinary competitor of the era."),
  d("DRIVER", "Driving ability", "qualifying", "Qualifying ability", "Extracting a single fast lap (or run) when the field is set by time trial."),
  d("DRIVER", "Driving ability", "racecraft", "Racecraft", "Reading a race: traffic, positioning, when to push and when to wait."),
  d("DRIVER", "Driving ability", "passing", "Passing ability", "Completing a pass cleanly once alongside."),
  d("DRIVER", "Driving ability", "defense", "Defensive ability", "Holding a position without contact."),
  d("DRIVER", "Driving ability", "consistency", "Consistency", "Lap-to-lap repeatability; low values mean more variation and more mistakes."),
  d("DRIVER", "Driving ability", "adaptability", "Adaptability", "Coping with changing conditions, unfamiliar tracks and damaged cars."),
  d("DRIVER", "Driving ability", "conservation", "Equipment conservation", "Saving tires, brakes and engine over a long race, where the era allows it."),
  // ── Driver: personality
  d("DRIVER", "Personality", "aggression", "Aggression", "Willingness to force a pass or make contact likely. Not misconduct."),
  d("DRIVER", "Personality", "patience", "Patience", "Willingness to wait for a better opportunity."),
  d("DRIVER", "Personality", "confidence", "Confidence", "Baseline self-belief; the season simulator moves it a little with results."),
  d("DRIVER", "Personality", "composure", "Composure", "Calm under pressure: late in races, on restarts, in a title fight."),
  d("DRIVER", "Personality", "riskTolerance", "Risk tolerance", "Acceptance of risk in exchange for position."),
  d("DRIVER", "Personality", "sportsmanship", "Sportsmanship", "Racing others as one would want to be raced. Reduces needless contact."),
  d("DRIVER", "Personality", "leadership", "Leadership", "Effect on a team's direction and morale.", false),
  d("DRIVER", "Personality", "determination", "Competitive determination", "Refusal to give up a position or a result."),
  // ── Driver: experience
  d("DRIVER", "Experience", "careerExperience", "Career experience", "Racing experience before and during the season."),
  d("DRIVER", "Experience", "dirtExperience", "Dirt experience", "Experience on dirt surfaces."),
  d("DRIVER", "Experience", "pavedExperience", "Paved experience", "Experience on paved surfaces."),
  d("DRIVER", "Experience", "stockCarExperience", "Stock-car experience", "Experience with full-bodied stock cars, as against modifieds, sprint cars or road cars.", false),
  // ── Team
  d("TEAM", "Team", "equipment", "Equipment quality", "The speed of the cars the team brings."),
  d("TEAM", "Team", "preparation", "Preparation quality", "Setup and pit work; also affects reliability."),
  d("TEAM", "Team", "reliability", "Reliability", "Mechanical soundness of the team's cars."),
  d("TEAM", "Team", "finances", "Financial resources", "Money to build, repair and travel.", false),
  d("TEAM", "Team", "development", "Development capability", "Ability to improve during a season.", false),
  d("TEAM", "Team", "morale", "Team morale", "Effect of the shop's spirit on performance.", false),
  d("TEAM", "Team", "stability", "Organizational stability", "Continuity of people and ownership.", false),
  d("TEAM", "Team", "driverPriority", "Driver priority", "How fully the team backs this entry within a multi-car operation.", false),
  d("TEAM", "Team", "makeSupport", "Manufacturer support", "Factory help received.", false),
  // ── Manufacturer
  d("MANUFACTURER", "Manufacturer", "enginePerformance", "Engine performance", "Power of the make's engines in the era."),
  d("MANUFACTURER", "Manufacturer", "reliability", "Reliability", "Durability of the make's parts."),
  d("MANUFACTURER", "Manufacturer", "technical", "Technical development", "Pace of the make's improvement.", false),
  d("MANUFACTURER", "Manufacturer", "factoryInvolvement", "Factory involvement", "Direct factory participation.", false),
  d("MANUFACTURER", "Manufacturer", "financialSupport", "Financial support", "Money offered to teams.", false),
  d("MANUFACTURER", "Manufacturer", "strength", "Competitive strength", "Overall standing of the make; a general adjustment to car speed."),
  // ── Track layout
  d("TRACK_LAYOUT", "Track", "passingDifficulty", "Passing difficulty", "1 = easy to pass, 100 = nearly impossible."),
  d("TRACK_LAYOUT", "Track", "roughness", "Roughness", "Surface condition: ruts, holes, dust, broken pavement."),
  d("TRACK_LAYOUT", "Track", "mechanicalStress", "Mechanical stress", "Load on engines, brakes and chassis."),
  d("TRACK_LAYOUT", "Track", "weatherSensitivity", "Weather sensitivity", "How much rain and heat change the racing."),
  d("TRACK_LAYOUT", "Track", "width", "Track width", "1 = single groove, 100 = very wide."),
];

export const ATTRIBUTE_BY_KEY = new Map(ATTRIBUTES.map((a) => [`${a.subject}:${a.key}`, a]));
export const attributesFor = (subject: SubjectType) => ATTRIBUTES.filter((a) => a.subject === subject);
export const isAttribute = (subject: SubjectType, key: string) => ATTRIBUTE_BY_KEY.has(`${subject}:${key}`);

/** The neutral value used — and labelled as an assumption — when a rating is unknown. */
export const NEUTRAL = 50;

/** A stored rating row, as the engine sees it. */
export interface RatingRow {
  attribute: string;
  value: number;
  seasonFrom: number;
  seasonTo: number | null;
  basis: Basis;
}

export interface ResolvedRating {
  value: number;
  basis: Basis;
  seasonFrom: number;
}

/**
 * The ratings in force for a season: for each attribute, the row whose
 * period covers the year, preferring the latest start. A row that begins
 * after the year is never used, so a later season's knowledge cannot leak
 * backwards into an earlier simulation.
 */
export function ratingsForYear(rows: readonly RatingRow[], year: number): Record<string, ResolvedRating> {
  const out: Record<string, ResolvedRating> = {};
  for (const r of rows) {
    if (r.seasonFrom > year) continue;
    if (r.seasonTo != null && r.seasonTo < year) continue;
    const cur = out[r.attribute];
    if (!cur || r.seasonFrom > cur.seasonFrom) out[r.attribute] = { value: r.value, basis: r.basis, seasonFrom: r.seasonFrom };
  }
  return out;
}

/**
 * The ratings a season of one series uses. A series' own rating wins; without
 * one, the rating that counts in every series is used. In the premier series,
 * a driver rated only in the feeder series is given a value worked out from
 * that (`feederValue`), so a driver who moves up is neither unknown nor as
 * good against Cup drivers as against the drivers left behind.
 */
export function ratingsForSeries(rows: readonly (RatingRow & { seriesId: string })[], year: number, series: { id: string; premier: boolean }): { ratings: Record<string, ResolvedRating>; fromFeeder: boolean } {
  const general = ratingsForYear(rows.filter((r) => r.seriesId === ""), year);
  const own = ratingsForYear(rows.filter((r) => r.seriesId !== "" && r.seriesId === series.id), year);
  const ratings = { ...general, ...own };
  let fromFeeder = false;
  if (series.premier) {
    const feeder = ratingsForYear(rows.filter((r) => r.seriesId !== "" && r.seriesId !== series.id), year);
    for (const [k, r] of Object.entries(feeder)) {
      if (ratings[k] || (k !== "rawSpeed" && k !== "qualifying")) continue;
      ratings[k] = { value: k === "rawSpeed" ? feederValue(r.value) : r.value, basis: "ESTIMATED", seasonFrom: r.seasonFrom };
      fromFeeder = true;
    }
  }
  return { ratings, fromFeeder };
}

/**
 * Raw speed in the premier series expected of a driver rated `value` in the
 * Grand National series: a straight line fitted to the 16 drivers who raced
 * there at least 15 times before their first Cup rating (1985–1991). A driver
 * who was ordinary there (50) starts a little below ordinary in Cup.
 */
export const feederValue = (value: number) => Math.round(45 + 0.35 * (value - 50));

/** Do two rating periods overlap? (Overlaps for the same attribute are refused.) */
export function periodsOverlap(a: { seasonFrom: number; seasonTo: number | null }, b: { seasonFrom: number; seasonTo: number | null }) {
  const aEnd = a.seasonTo ?? Infinity;
  const bEnd = b.seasonTo ?? Infinity;
  return a.seasonFrom <= bEnd && b.seasonFrom <= aEnd;
}

export const ratingValue = z.number().int("Ratings are whole numbers").min(1, "Ratings run 1–100").max(100, "Ratings run 1–100");

/** A rating must say where it comes from: documented values cite research, others explain themselves. */
export const ratingInputSchema = z
  .object({
    attribute: z.string().min(1),
    value: ratingValue,
    seasonFrom: z.number().int().min(1948).max(2200),
    seasonTo: z.number().int().min(1948).max(2200).nullable(),
    basis: z.enum(["DOCUMENTED", "ESTIMATED", "ALTERNATE_HISTORY"]),
    explanation: z.string().max(2000).nullable(),
    researchId: z.string().nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.seasonTo != null && v.seasonTo < v.seasonFrom) ctx.addIssue({ code: "custom", path: ["seasonTo"], message: "Ends before it begins" });
    if (v.basis === "DOCUMENTED" && !v.researchId) ctx.addIssue({ code: "custom", path: ["researchId"], message: "A documented rating cites a research reference" });
    if (v.basis !== "DOCUMENTED" && !v.explanation?.trim()) ctx.addIssue({ code: "custom", path: ["explanation"], message: "Explain how this estimate was reached" });
  });
export type RatingInput = z.infer<typeof ratingInputSchema>;
