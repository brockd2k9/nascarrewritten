import type { LineupChange } from "./silly-season";

/**
 * Ripple effects (the owner's request, 2026-12-22): an approved death has
 * knock-on effects on the people and teams documented as connected to the
 * driver. Each becomes a question with options; the owner chooses one, and
 * nothing is decided automatically. A question bears on the season its
 * effect falls in (a relative's debut may be years later).
 */

export type ProposalKindForRipple = "TEAM_SALE" | "TEAM_CLOSURE" | "DRIVER_RETIREMENT";

export interface RippleOption {
  key: string;
  label: string;
  /** The change it makes once chosen (null = nothing changes). */
  change: LineupChange | null;
  kind: ProposalKindForRipple | null;
}

export interface RippleSpec {
  autoKey: string;
  subjectPersonId: string | null;
  subjectTeamId: string | null;
  year: number;
  title: string;
  connection: string;
  options: RippleOption[];
}

export interface Relative {
  id: string;
  name: string;
  /** How the relative is related to the person who died: "child", "parent", "sibling", "spouse". */
  relation: string;
  alive: boolean;
  /** Seasons in which the relative has premier-series entries (results or planned). */
  entryYears: number[];
}

export interface DeathInput {
  personId: string;
  name: string;
  /** The season the death happened in. */
  year: number;
  /** Teams the person owned at the time. */
  teams: { id: string; name: string }[];
  relatives: Relative[];
}

export function deathRipples(d: DeathInput): RippleSpec[] {
  const out: RippleSpec[] = [];
  const next = d.year + 1;
  const heirs = d.relatives.filter((r) => r.alive);
  for (const t of d.teams) {
    out.push({
      autoKey: `death:${d.personId}:team:${t.id}`,
      subjectPersonId: null,
      subjectTeamId: t.id,
      year: next,
      title: `What happens to ${t.name} after ${d.name}'s death?`,
      connection: `${d.name} owned ${t.name}.`,
      options: [
        ...heirs.map((r): RippleOption => ({
          key: `family:${r.id}`,
          label: `${r.name} (${d.name}'s ${r.relation}) takes over the team from ${next}`,
          change: { lineup: "SELL", season: next, teamId: t.id, buyerId: r.id },
          kind: "TEAM_SALE",
        })),
        { key: "close", label: `The team closes after ${d.year}`, change: { lineup: "CLOSE", season: next, teamId: t.id }, kind: "TEAM_CLOSURE" },
        { key: "later", label: "No change here: leave it to the Silly Season (a sale or another move can be proposed there)", change: null, kind: null },
      ],
    });
  }
  for (const r of heirs) {
    const raced = r.entryYears.some((y) => y <= d.year);
    const later = r.entryYears.filter((y) => y > d.year).sort((a, b) => a - b);
    const connection = `${r.name} is ${d.name}'s ${r.relation}.`;
    if (raced) {
      const options: RippleOption[] = [{ key: "as-history", label: `${r.name} races on as in history`, change: null, kind: null }];
      if (later[0] === next) options.push({ key: "sit-out", label: `${r.name} steps away for the ${next} season`, change: { lineup: "SIT_OUT", season: next, driverId: r.id }, kind: "DRIVER_RETIREMENT" });
      options.push({ key: "retire", label: `${r.name} retires after ${d.year}`, change: { lineup: "RETIRE", season: next, driverId: r.id }, kind: "DRIVER_RETIREMENT" });
      out.push({ autoKey: `death:${d.personId}:person:${r.id}`, subjectPersonId: r.id, subjectTeamId: null, year: next, title: `How does ${d.name}'s death affect ${r.name}'s career?`, connection, options });
      continue;
    }
    const debut = later[0] ?? null;
    const year = debut ?? next;
    const options: RippleOption[] = [
      { key: "as-history", label: debut ? `${r.name} debuts in ${debut} as in history` : `${r.name}'s career goes as in history (decided when it starts)`, change: null, kind: null },
    ];
    if (debut) options.push({ key: "delay", label: `${r.name}'s debut is delayed: no races in ${debut}`, change: { lineup: "SIT_OUT", season: debut, driverId: r.id }, kind: "DRIVER_RETIREMENT" });
    options.push({ key: "never", label: `${r.name} never races in the series`, change: { lineup: "RETIRE", season: year, driverId: r.id }, kind: "DRIVER_RETIREMENT" });
    out.push({ autoKey: `death:${d.personId}:person:${r.id}`, subjectPersonId: r.id, subjectTeamId: null, year, title: `Does ${r.name} still race after ${d.name}'s death?`, connection, options });
  }
  return out;
}

/** How B is related to A, for a link of `type` read from A's side. */
export function relationTo(type: "PARENT_OF" | "SIBLING_OF" | "SPOUSE_OF", aIsDeceased: boolean): string {
  if (type === "PARENT_OF") return aIsDeceased ? "child" : "parent";
  return type === "SIBLING_OF" ? "sibling" : "spouse";
}

/**
 * Well-documented racing families, as pairs of person slugs. Added to the
 * family register as PROPOSED (only where both people are in the register):
 * the owner checks each one before ripple effects follow it.
 */
export const STARTER_FAMILY_LINKS: { a: string; b: string; type: "PARENT_OF" | "SIBLING_OF"; source: string }[] = [
  { a: "lee-petty", b: "richard-petty", type: "PARENT_OF", source: "Richard Petty is Lee Petty's son." },
  { a: "lee-petty", b: "maurice-petty", type: "PARENT_OF", source: "Maurice Petty is Lee Petty's son." },
  { a: "richard-petty", b: "maurice-petty", type: "SIBLING_OF", source: "Richard and Maurice Petty are brothers." },
  { a: "richard-petty", b: "kyle-petty", type: "PARENT_OF", source: "Kyle Petty is Richard Petty's son." },
  { a: "buck-baker", b: "buddy-baker", type: "PARENT_OF", source: "Buddy Baker is Buck Baker's son." },
  { a: "ned-jarrett", b: "dale-jarrett", type: "PARENT_OF", source: "Dale Jarrett is Ned Jarrett's son." },
  { a: "ralph-earnhardt", b: "dale-earnhardt", type: "PARENT_OF", source: "Dale Earnhardt is Ralph Earnhardt's son." },
  { a: "bobby-allison", b: "donnie-allison", type: "SIBLING_OF", source: "Bobby and Donnie Allison are brothers." },
  { a: "bobby-allison", b: "davey-allison", type: "PARENT_OF", source: "Davey Allison is Bobby Allison's son." },
  { a: "tim-flock", b: "fonty-flock", type: "SIBLING_OF", source: "Tim and Fonty Flock are brothers." },
  { a: "tim-flock", b: "bob-flock", type: "SIBLING_OF", source: "Tim and Bob Flock are brothers." },
  { a: "fonty-flock", b: "bob-flock", type: "SIBLING_OF", source: "Fonty and Bob Flock are brothers." },
  { a: "tim-flock", b: "ethel-flock-mobley", type: "SIBLING_OF", source: "Ethel Flock Mobley is the Flock brothers' sister." },
  { a: "darrell-waltrip", b: "michael-waltrip", type: "SIBLING_OF", source: "Darrell and Michael Waltrip are brothers." },
  { a: "terry-labonte", b: "bobby-labonte", type: "SIBLING_OF", source: "Terry and Bobby Labonte are brothers." },
  { a: "geoff-bodine", b: "brett-bodine", type: "SIBLING_OF", source: "Geoff and Brett Bodine are brothers." },
  { a: "rusty-wallace", b: "kenny-wallace", type: "SIBLING_OF", source: "Rusty and Kenny Wallace are brothers." },
  { a: "rusty-wallace", b: "mike-wallace", type: "SIBLING_OF", source: "Rusty and Mike Wallace are brothers." },
  { a: "benny-parsons", b: "phil-parsons", type: "SIBLING_OF", source: "Benny and Phil Parsons are brothers." },
];
