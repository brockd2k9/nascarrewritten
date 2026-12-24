/**
 * Crew chiefs in the simulator (the owner's request, 2026-12-22).
 *
 * Only real people. A crew chief joining, leaving or moving between teams is
 * a proposal; once approved it moves the team's preparation (setup and pit
 * work) a little, by the crew chief's rating from this universe's results.
 */

import researched from "./data/crew-chiefs-researched.json";

export interface StarterCrewChief { firstName: string; lastName: string; slug: string; team: string; startYear: number; endYear: number | null; source: string }

/**
 * A starter list of well-documented crew chief pairings, added to the
 * register as PROPOSED: the owner checks each one before it is used. The
 * person is added to the register (if missing) only when approved. Years are
 * the seasons the sources give; where they are vague the range is the part
 * the source states.
 */
export const STARTER_CREW_CHIEFS: StarterCrewChief[] = [
  { firstName: "Dale", lastName: "Inman", slug: "dale-inman", team: "petty-enterprises", startYear: 1967, endYear: 1980, source: "Wikipedia (Dale Inman): Richard Petty's crew chief in 1967, when Petty won 27 races; he left the team days after the 1981 Daytona 500." },
  { firstName: "Dale", lastName: "Inman", slug: "dale-inman", team: "hagan-enterprises", startYear: 1984, endYear: 1984, source: "Wikipedia (Dale Inman): crew chief for Terry Labonte's 1984 championship with Hagan Racing." },
  { firstName: "Dale", lastName: "Inman", slug: "dale-inman", team: "petty-enterprises", startYear: 1986, endYear: 1988, source: "Wikipedia (Dale Inman): Richard Petty's crew chief again for 1986–1988." },
  { firstName: "Harry", lastName: "Hyde", slug: "harry-hyde", team: "k-and-k-insurance-racing", startYear: 1965, endYear: 1977, source: "Wikipedia (Harry Hyde): hired by Nord Krauskopf in 1965 as K&K Insurance's crew chief; 1970 champion with Bobby Isaac; Krauskopf sold the team in 1977." },
  { firstName: "Harry", lastName: "Hyde", slug: "harry-hyde", team: "all-star-racing", startYear: 1984, endYear: 1984, source: "Wikipedia (Harry Hyde): hired in 1984 by Rick Hendrick as crew chief of All Star Racing, before Hendrick bought the team out." },
  { firstName: "Kirk", lastName: "Shelmerdine", slug: "kirk-shelmerdine", team: "richard-childress-racing", startYear: 1980, endYear: 1992, source: "Wikipedia (Kirk Shelmerdine): crew chief for Richard Childress (1980–81), Ricky Rudd (1982–83) and Dale Earnhardt from 1984; retired from crew chief duties in 1992." },
  { firstName: "Buddy", lastName: "Parrott", slug: "buddy-parrott", team: "digard-motorsports", startYear: 1977, endYear: 1980, source: "Wikipedia (Buddy Parrott): DiGard's crew chief for Darrell Waltrip from May 1977; fired from DiGard in 1980." },
  { firstName: "Waddell", lastName: "Wilson", slug: "waddell-wilson", team: "ranier-racing", startYear: 1980, endYear: 1980, source: "Wikipedia (Waddell Wilson): crew chief for Harry Ranier's team when Buddy Baker won the 1980 Daytona 500." },
  { firstName: "Waddell", lastName: "Wilson", slug: "waddell-wilson", team: "ranier-lundy-racing", startYear: 1983, endYear: 1986, source: "Wikipedia (Waddell Wilson): with Cale Yarborough for Harry Ranier's team, 1983–1986 (Daytona 500 wins in 1983 and 1984)." },
  { firstName: "Waddell", lastName: "Wilson", slug: "waddell-wilson", team: "hendrick-motorsports", startYear: 1987, endYear: 1990, source: "Wikipedia (Waddell Wilson): crew chief of Hendrick Motorsports' third team from 1987; Ricky Rudd's crew chief there in 1990." },
];

/**
 * Pairings read from Wikipedia's Cup season articles (which list crew chiefs
 * for 1965 and 1978–1991) and, before 1978, from the articles of the people
 * themselves. Teams are matched to the register by season, car number and
 * driver. How it was made: scripts/research/crew-chiefs.
 */
export const RESEARCHED_CREW_CHIEFS: StarterCrewChief[] = researched;

/** Everything the starter list offers: the hand-checked pairings, then the researched ones. */
export const starterCrewChiefList = (): StarterCrewChief[] => [...STARTER_CREW_CHIEFS, ...RESEARCHED_CREW_CHIEFS];

/** The most a crew chief moves a team's preparation, up and down. */
export const CHIEF_MAX = 4;
export const CHIEF_MIN = -3;
/** Starts needed before a crew chief has a rating (fewer: 0). */
export const CHIEF_MIN_STARTS = 10;

export interface ChiefRecord { starts: number; top5: number; wins: number }

/** A crew chief's rating: preparation points, from the top-five share of the cars his teams ran in this universe. */
export function chiefRating(r: ChiefRecord | undefined): number {
  if (!r || r.starts < CHIEF_MIN_STARTS) return 0;
  const share = r.top5 / r.starts;
  return Math.max(CHIEF_MIN, Math.min(CHIEF_MAX, Math.round((share - 0.2) * 15)));
}

export interface TenureRow {
  personId: string;
  startYear: number;
  endYear: number | null;
  /** Made by an approved proposal in this universe. */
  joinedInUniverse: boolean;
  /** Ended in this universe: the year it ended in the register before (null = no end given). */
  endedInUniverse: boolean;
  realEndYear: number | null;
}

const active = (from: number, to: number | null, year: number) => from <= year && (to == null || to >= year);

/**
 * How much a team's preparation moves in `year` from crew chief changes in
 * this universe: a crew chief who joined adds his rating; one who left before
 * the register says he did takes it away (for two seasons if the register
 * gives no end). Real pairings are already in the ratings.
 */
export function chiefPreparationDelta(rows: TenureRow[], ratings: Map<string, number>, year: number): number {
  let d = 0;
  for (const r of rows) {
    const rating = ratings.get(r.personId) ?? 0;
    if (!rating) continue;
    if (r.joinedInUniverse && active(r.startYear, r.endYear, year)) d += rating;
    if (r.endedInUniverse && r.endYear != null && r.endYear < year && !r.joinedInUniverse) {
      const realEnd = r.realEndYear ?? r.endYear + 2;
      if (year <= realEnd) d -= rating;
    }
  }
  return Math.max(-CHIEF_MAX - 2, Math.min(CHIEF_MAX + 2, d));
}

/** Chance a crew chief leaves a team after a season. */
export function chiefLeaveChance(o: { form: number; starts: number; regular: number; seasons: number }): number {
  if (o.starts < o.regular) return 0;
  if (o.form < 30) return 0.25;
  if (o.form < 40) return 0.12;
  return o.seasons >= 8 ? 0.04 : 0;
}
