import researched from "./data/sponsors-researched.json";

/**
 * Sponsors in the simulator (the owner's request, 2026-12-22).
 *
 * Only real companies from the sponsor register are used, and only those the
 * owner approved. A sponsor joining or leaving is a proposal; once approved
 * it moves the team's equipment a little from the next season.
 */

/**
 * A starter list of well-documented team sponsors, added to the register as
 * PROPOSED: the owner checks each one before the simulator may use it.
 * `firstYear` is the first season commonly given for the company as a
 * premier-series team sponsor; before it, the simulator does not offer it.
 */
export const STARTER_SPONSORS: StarterSponsor[] = [
  { name: "STP", industry: "Automotive products", firstYear: 1972, source: "Commonly documented: STP's sponsorship of Petty Enterprises began in 1972." },
  { name: "Coca-Cola", industry: "Soft drinks", firstYear: 1972, source: "Commonly documented: Coca-Cola backed Junior Johnson's team with Bobby Allison in 1972." },
  { name: "Purolator", industry: "Automotive filters", firstYear: 1972, source: "Commonly documented: Purolator backed the Wood Brothers' Mercury with David Pearson in the 1970s." },
  { name: "Gatorade", industry: "Sports drinks", firstYear: 1976, source: "Commonly documented: Gatorade backed DiGard's car with Darrell Waltrip from 1976." },
  { name: "Mountain Dew", industry: "Soft drinks", firstYear: 1981, source: "Commonly documented: Mountain Dew backed Junior Johnson's team with Darrell Waltrip from 1981." },
  { name: "Wrangler", industry: "Clothing", firstYear: 1981, source: "Commonly documented: Wrangler Jeans backed Dale Earnhardt's car from 1981." },
  { name: "Miller High Life", industry: "Beer", firstYear: 1983, source: "Commonly documented: Miller High Life backed DiGard's car with Bobby Allison in 1983." },
  { name: "Budweiser", industry: "Beer", firstYear: 1984, source: "Commonly documented: Budweiser backed Junior Johnson's team with Darrell Waltrip from 1984." },
  { name: "Tide", industry: "Household products", firstYear: 1987, source: "Commonly documented: Tide backed Hendrick Motorsports' car with Darrell Waltrip from 1987." },
  { name: "GM Goodwrench", industry: "Automotive service", firstYear: 1988, source: "Commonly documented: GM Goodwrench backed Richard Childress Racing with Dale Earnhardt from 1988." },
];

export interface StarterSponsor { name: string; industry: string | null; firstYear: number; lastYear?: number | null; source: string }

/**
 * The researched list (the owner's request, 2026-12-23): companies that
 * Wikipedia's NASCAR team, driver and season articles name as sponsors of a
 * car, each with the earliest year found and the sentences it came from.
 * Built by scripts/research/sponsors (see its README); each is PROPOSED for the owner.
 */
export const RESEARCHED_SPONSORS: StarterSponsor[] = researched as StarterSponsor[];

/** Everything "Add the starter list" offers: the hand-checked ten first, then the researched list (one per name). */
export function starterSponsorList(): StarterSponsor[] {
  const seen = new Set<string>();
  const out: StarterSponsor[] = [];
  for (const s of [...STARTER_SPONSORS, ...RESEARCHED_SPONSORS]) {
    const slug = sponsorSlug(s.name);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    out.push(s);
  }
  return out;
}

/** Equipment points a sponsor brings, or a lost one takes away (for two seasons). */
export const SPONSOR_GAIN = 3;
export const SPONSOR_LOSS = 3;
const CAP = 5;

export interface SponsorRow {
  startYear: number;
  endYear: number | null;
  /** Made (joined) by an approved proposal in this universe. */
  joinedInUniverse: boolean;
  /** Ended by an approved proposal in this universe. */
  endedInUniverse: boolean;
}

/**
 * How much a team's equipment moves in `year` from sponsors that joined or
 * left in this universe. Real sponsorships are already in the ratings.
 */
export function sponsorEquipmentDelta(rows: SponsorRow[], year: number): number {
  const active = rows.filter((r) => r.startYear <= year && (r.endYear == null || r.endYear >= year));
  let d = active.filter((r) => r.joinedInUniverse).length * SPONSOR_GAIN;
  // A sponsor lost in this universe hurts for two seasons, unless another has come in.
  if (!active.length) d -= rows.filter((r) => r.endedInUniverse && r.endYear != null && r.endYear < year && r.endYear >= year - 2).length > 0 ? SPONSOR_LOSS : 0;
  return Math.max(-CAP, Math.min(CAP, d));
}

export function sponsorSlug(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
