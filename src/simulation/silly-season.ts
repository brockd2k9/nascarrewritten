import { chiefLeaveChance } from "./crew-chiefs";
import { MAKE_LIMIT_EFFECT, PARITY_FLOOR, PARITY_STEP, type RuleRow } from "./rules";
import { enterChance, FACTORY_EFFECT, FACTORY_ERA, withdrawChance } from "./factories";
import { SPONSOR_GAIN, SPONSOR_LOSS } from "./sponsors";
import { createRng } from "./rng";

/**
 * The silly season: between one season and the next, compare what happened in
 * this universe with what happened in reality, and suggest how the next
 * season's lineup should differ. Pure and seeded: the same inputs and seed
 * give the same suggestions; another seed gives another plausible offseason.
 *
 * The next season's real lineup is the default. A suggestion is only ever a
 * proposal: an administrator approves it before any entry list changes, and
 * an approval changes one season only. The following offseason starts by
 * asking whether each changed ride continues.
 */

/** What approving a lineup change does to the open races of one season. */
export type LineupChange =
  /** The two drivers trade all their entries. */
  | { lineup: "SWAP"; season: number; driverId: string; otherDriverId: string }
  /** The driver takes a team's car; whoever was entered in it loses those entries. */
  | { lineup: "SEAT"; season: number; driverId: string; teamId: string; carNumber: string | null }
  /** The driver is added to `races` races spread over the schedule (null = every race). */
  | { lineup: "ADD"; season: number; driverId: string; teamId: string | null; carNumber: string | null; manufacturerId: string | null; races: number | null }
  /** The driver runs `races` points races in all: entries are added (with the given or usual ride) or removed, spread over the schedule. */
  | { lineup: "RACES"; season: number; driverId: string; races: number; teamId: string | null; carNumber: string | null }
  /** The driver's entries are removed. */
  | { lineup: "SIT_OUT"; season: number; driverId: string }
  /** The team's entries (or one car's) are removed. */
  | { lineup: "WITHDRAW_TEAM"; season: number; teamId: string; carNumber: string | null }
  /** The driver retires after the season before `season`: out of this and every later season. */
  | { lineup: "RETIRE"; season: number; driverId: string }
  /** The team's owners sell it to `buyerId`, who owns it from `season` on. */
  | { lineup: "SELL"; season: number; teamId: string; buyerId: string }
  /** The team closes for good after the season before `season`. */
  | { lineup: "CLOSE"; season: number; teamId: string }
  /** A sponsor from the register backs the team from `season` on. */
  | { lineup: "SPONSOR_JOIN"; season: number; teamId: string; sponsorId: string }
  /** The sponsor's backing of the team ends with the season before `season`. */
  | { lineup: "SPONSOR_LEAVE"; season: number; teamId: string; sponsorId: string }
  /** A manufacturer's factory program enters from `season`, signing a team (its cars switch to the make) or backing those already running it. */
  | { lineup: "MAKE_ENTER"; season: number; manufacturerId: string; teamId: string | null }
  /** A manufacturer's factory program withdraws after the season before `season`. */
  | { lineup: "MAKE_WITHDRAW"; season: number; manufacturerId: string }
  /** A rule limits a make's engines for `season`. */
  | { lineup: "RULE_MAKE_LIMIT"; season: number; manufacturerId: string }
  /** Rules bring the cars closer together from `season` on. */
  | { lineup: "RULE_PARITY"; season: number }
  /** A new points system from `season` on. */
  | { lineup: "RULE_POINTS"; season: number; pointsSystemId: string }
  /** A track joins the `season` schedule with a race on `date`. */
  | { lineup: "TRACK_JOIN"; season: number; trackId: string; date: string; laps: number | null; name: string }
  /** A track's races leave the `season` schedule. */
  | { lineup: "TRACK_LEAVE"; season: number; trackId: string }
  /** A team's cars switch to another make from `season`. */
  | { lineup: "TEAM_MAKE_SWITCH"; season: number; teamId: string; fromManufacturerId: string | null; toManufacturerId: string }
  /** A crew chief leaves `fromTeamId` after the season before `season` and/or joins `toTeamId` for `season`. */
  | { lineup: "CREW_CHIEF_MOVE"; season: number; personId: string; fromTeamId: string | null; toTeamId: string | null };

/** Starts, wins and the sum of finish scores (see finishScore). */
export interface Form { starts: number; wins: number; score: number }
export interface Ride { teamId: string | null; carNumber: string | null; manufacturerId: string | null; races: number }

export interface SillyDriver {
  id: string;
  name: string;
  /** This universe's season, and the same season in reality (null = did not race, or no record). */
  universe: Form;
  real: Form | null;
  /** Main ride in the season just finished, and in the next season's lineup as it stands. */
  ride: Ride | null;
  next: Ride | null;
  /** Races entered next season with any team. */
  nextRaces: number;
  /** Age at the end of the season (null = birth year unknown). */
  age?: number | null;
  /** Premier-series seasons with a start, this one included. */
  seasons?: number;
}
/** A driver's season in the second series (Grand National), weighed for a Cup opportunity. */
export interface SillyProspect {
  id: string;
  name: string;
  /** This universe's season in the second series. */
  form: Form;
  /** Final points position there (null = not known). */
  position: number | null;
  /** Points races run there this season. */
  races: number;
  /** Main ride there, and its team's name. */
  ride: Ride | null;
  teamName: string | null;
  /** Cup races already entered next season. */
  cupNextRaces: number;
  /** The second series' name, for the proposals' wording. */
  series: string;
}
export interface SillyOwner { id: string; name: string; age: number | null; dead: boolean }
export interface SillyTeam {
  id: string;
  name: string;
  ownerIds: string[];
  universe: Form;
  real: Form | null;
  nextCars: { carNumber: string | null; races: number }[];
  /** Principal owners at the end of the season (null = not known). */
  owners?: SillyOwner[];
  /** The make most of the team's next-season cars run (null = not known). */
  makeId?: string | null;
  /** Sponsors backing the team at the end of the season. */
  sponsors?: { id: string; name: string; since: number; lastYear: number | null }[];
}
/** A manufacturer: its season in this universe and its factory state. */
export interface SillyMake {
  id: string;
  name: string;
  universe: Form;
  /** Raced this season. A make that did not race enters only within the years the register gives it. */
  raced: boolean;
  firstYear: number | null;
  lastYear: number | null;
  /** The latest factory change in this universe (null = as in history). */
  state: { move: "ENTER" | "WITHDRAW"; since: number } | null;
}
/** An approved sponsor in the register that backs no team. */
export interface SillySponsor { id: string; name: string; firstYear: number; lastYear: number | null }
export interface SillyInput {
  year: number;
  seed: string;
  /** Races run this season. */
  races: number;
  drivers: SillyDriver[];
  teams: SillyTeam[];
  /** Drivers whose ride this season came from an approved change. */
  changedDriverIds: string[];
  /** Drivers and teams already decided on this offseason: left alone. */
  settledIds: string[];
  /** Approved sponsors free to back a team. */
  sponsors?: SillySponsor[];
  /** Manufacturers in the register. */
  makes?: SillyMake[];
  /** Rule changes approved in this universe. */
  rules?: RuleRow[];
  /** The next season's schedule and the tracks that could join or leave it. */
  schedule?: SillySchedule;
  /** Approved crew chiefs with a team at the end of the season, and their rating. */
  crewChiefs?: SillyChief[];
  /** Second-series (Grand National) drivers who might earn a Cup opportunity. */
  prospects?: SillyProspect[];
}

export interface SillyChief {
  id: string;
  name: string;
  teamId: string;
  since: number | null;
  rating: number;
}

export interface SillySchedule {
  /** Tracks with races on the next season's schedule. */
  next: { id: string; name: string; closedYear: number | null }[];
  /** Fatal accidents this season, by track. */
  deaths: { trackId: string; trackName: string; driverName: string }[];
  /** Real tracks not on the next schedule that could join it. */
  candidates: { id: string; name: string; why: "RETURN" | "EARLY"; lastYear: number | null; laterYear: number | null; date: string; laps: number | null; raceName: string }[];
}

export interface SillyProposal {
  kind: "DRIVER_TEAM_CHANGE" | "DRIVER_RETIREMENT" | "TEAM_ENTRY" | "TEAM_CLOSURE" | "TEAM_SALE" | "SPONSORSHIP" | "MANUFACTURER_CHANGE" | "RULE_CHANGE" | "TRACK_CHANGE" | "CREW_CHIEF_CHANGE";
  title: string;
  whatHappened: string;
  rationale: string;
  immediateEffects: string;
  futureEffects: string;
  personId: string | null;
  person2Id: string | null;
  teamId: string | null;
  influences: Record<string, unknown>;
  change: LineupChange;
}

/** 100 for a win; otherwise 90 for second in a large field down to 0 for last. */
export function finishScore(finish: number, field: number): number {
  if (finish <= 1) return 100;
  return field > 1 ? (90 * Math.max(0, field - finish)) / (field - 1) : 0;
}

/** Average finish score, pulled toward an ordinary 45 when there are few starts. */
export const formOf = (f: Form): number => (f.score + 45 * 5) / (f.starts + 5);

const MIN_STARTS = 5;
const MAX_RIDE_CHANGES = 8;
const MAX_PROMOTIONS = 3;
/** Part-time Cup schedule offered when no seat opens up. */
export const PROMOTION_RACES = 6;
const MAX_CHIEF_CHANGES = 3;
const MAX_MAKE_SWITCHES = 3;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const line = (f: Form | null) => (f && f.starts ? `${plural(f.starts, "start")}, ${plural(f.wins, "win")}, form ${Math.round(formOf(f))}` : "no starts on record");
const lastName = (name: string) => name.replace(/,? (Jr|Sr|II|III|IV)\.?$/i, "").split(" ").at(-1)!.toLowerCase();

export function proposeSillySeason(input: SillyInput): SillyProposal[] {
  const { year } = input;
  const season = year + 1;
  const rng = createRng(`${input.seed}|silly-season|${year}`);
  const drivers = [...input.drivers].sort((a, b) => a.id.localeCompare(b.id));
  const teams = new Map(input.teams.map((t) => [t.id, t]));
  const used = new Set(input.settledIds);
  const out: SillyProposal[] = [];

  const teamName = (id: string | null | undefined) => (id ? (teams.get(id)?.name ?? "an unknown team") : "an unrecorded team");
  const teamForm = (id: string | null | undefined) => (id && teams.has(id) ? formOf(teams.get(id)!.universe) : 45);
  /** Form above (or below) the same season in reality; without a real record, against an ordinary driver. */
  const surprise = (d: SillyDriver) => formOf(d.universe) - (d.real ? formOf(d.real) : 45);
  /** Drivers who own their car, by record or by the team bearing their name, keep it. */
  const ownsRide = (d: SillyDriver, ride: Ride | null) => {
    const t = ride?.teamId ? teams.get(ride.teamId) : null;
    return !!t && (t.ownerIds.includes(d.id) || t.name.toLowerCase().split(/[^a-z']+/).includes(lastName(d.name)));
  };
  const holder = (teamId: string, carNumber: string | null, not: string) =>
    drivers
      .filter((d) => d.id !== not && d.next?.teamId === teamId && !used.has(d.id))
      .sort((a, b) => Number(b.next!.carNumber === carNumber) - Number(a.next!.carNumber === carNumber) || b.next!.races - a.next!.races)[0];
  const evidence = (...ds: SillyDriver[]) => Object.fromEntries(ds.map((d) => [d.name, { [`${year} in this universe`]: line(d.universe), [`${year} in reality`]: line(d.real) }]));
  const add = (p: SillyProposal, ...ids: (string | null)[]) => {
    out.push(p);
    for (const id of ids) if (id) used.add(id);
  };

  // 1. Rides changed by an earlier approval: does the driver stay?
  for (const d of drivers.filter((x) => input.changedDriverIds.includes(x.id))) {
    const teamId = d.ride?.teamId;
    if (used.has(d.id) || !teamId || !d.next || d.next.teamId === teamId) continue; // absent next season: step 2
    if (formOf(d.universe) < 30) continue; // the experiment failed: the default lineup stands
    const other = holder(teamId, d.ride!.carNumber, d.id);
    if (!other || ownsRide(other, other.next)) continue;
    add(
      {
        kind: "DRIVER_TEAM_CHANGE",
        title: `${d.name} stays with ${teamName(teamId)} for ${season}`,
        whatHappened: `${d.name} drove for ${teamName(teamId)} in ${year} because of an earlier change in this universe (${line(d.universe)}).`,
        rationale: `The ${season} lineup still has ${d.name} with ${teamName(d.next.teamId)}, as in reality. Nothing in ${year} gives a reason for the two to part.`,
        immediateEffects: `${d.name} and ${other.name} trade their ${season} entries: ${other.name} drives for ${teamName(d.next.teamId)}.`,
        futureEffects: `The ${season} offseason asks again whether the ride continues.`,
        personId: d.id, person2Id: other.id, teamId,
        influences: evidence(d, other),
        change: { lineup: "SWAP", season, driverId: d.id, otherDriverId: other.id },
      },
      d.id, other.id,
    );
  }

  // 2. Drivers whose real careers stop here, but who did better in this universe.
  const regular = Math.max(MIN_STARTS, Math.ceil(input.races * 0.25));
  for (const d of drivers) {
    if (used.has(d.id) || d.next || d.universe.starts < regular || !d.ride) continue;
    const form = formOf(d.universe);
    const extraWins = d.universe.wins - (d.real?.wins ?? 0);
    const kept = input.changedDriverIds.includes(d.id) && form >= 45;
    if (!kept && !(form >= 45 && (surprise(d) >= 8 || extraWins >= 1))) continue;
    const { teamId, carNumber, manufacturerId } = d.ride;
    const other = teamId ? holder(teamId, carNumber, d.id) : undefined;
    if (other && ownsRide(other, other.next)) continue;
    const change: LineupChange = other
      ? { lineup: "SEAT", season, driverId: d.id, teamId: teamId!, carNumber: other.next!.carNumber }
      : { lineup: "ADD", season, driverId: d.id, teamId, carNumber, manufacturerId, races: d.universe.starts };
    const entrant = teamId && teamName(teamId) !== d.name ? ` for ${teamName(teamId)}` : "";
    add(
      {
        kind: other || !teamId ? "DRIVER_RETIREMENT" : "TEAM_ENTRY",
        title: `${d.name} races on in ${season}`,
        whatHappened: d.real
          ? `${d.name} ${surprise(d) >= 8 ? "did better" : extraWins > 0 ? "won more" : "raced"} in ${year} in this universe (${line(d.universe)}) ${surprise(d) >= 8 || extraWins > 0 ? "than in reality" : "and in reality"} (${line(d.real)}).`
          : `${d.name} raced in ${year} in this universe (${line(d.universe)}), but not in reality.`,
        rationale: `${d.name} is not in the real ${season} lineup. The archive does not say why (it may be retirement, injury, death or another choice), so check the history before approving. After this ${year} season there is a reason to continue.`,
        immediateEffects: other ? `${d.name} keeps a ${teamName(teamId)} car for ${season}. ${other.name} loses those entries.` : `${d.name} is entered${entrant} in about as many ${season} races as this year (${d.universe.starts}).`,
        futureEffects: `The ${season} offseason asks again whether ${d.name} continues.`,
        personId: d.id, person2Id: other?.id ?? null, teamId,
        influences: evidence(...(other ? [d, other] : [d])),
        change,
      },
      d.id, other?.id ?? null,
    );
  }

  // 3. Ride changes: drivers who beat their real season move up; drivers who fell short make room.
  const rising = drivers
    .filter((d) => !used.has(d.id) && d.next && d.nextRaces >= MIN_STARTS && d.universe.starts >= MIN_STARTS && surprise(d) >= 6 && !ownsRide(d, d.next))
    .sort((a, b) => surprise(b) - surprise(a) || a.id.localeCompare(b.id));
  let changes = 0;
  for (const d of rising) {
    if (changes >= MAX_RIDE_CHANGES) break;
    if (used.has(d.id) || !rng.chance(surprise(d) / 20)) continue;
    const seats = drivers
      .filter((o) => o.id !== d.id && !used.has(o.id) && o.next?.teamId && o.next.teamId !== d.next!.teamId && o.universe.starts >= MIN_STARTS && surprise(o) < 0)
      .filter((o) => !ownsRide(o, o.next) && o.nextRaces >= d.nextRaces * 0.6 && formOf(o.universe) < formOf(d.universe))
      .map((o) => ({ item: o, weight: teamForm(o.next!.teamId) - teamForm(d.next!.teamId) - surprise(o) / 2 }))
      .filter((s) => s.weight > 0 && teamForm(s.item.next!.teamId) >= teamForm(d.next!.teamId) + 3);
    if (!seats.length) continue;
    const other = rng.weighted(seats);
    add(
      {
        kind: "DRIVER_TEAM_CHANGE",
        title: `${d.name} replaces ${other.name} at ${teamName(other.next!.teamId)} for ${season}`,
        whatHappened: `${d.name} did better in ${year} than in reality (${line(d.universe)}; in reality ${line(d.real)}). ${other.name} did worse (${line(other.universe)}; in reality ${line(other.real)}).`,
        rationale: `${teamName(other.next!.teamId)} had the stronger cars in this universe's ${year} season (team form ${Math.round(teamForm(other.next!.teamId))}, against ${Math.round(teamForm(d.next!.teamId))} for ${teamName(d.next!.teamId)}), and a reason to prefer the driver in form.`,
        immediateEffects: `The two trade their ${season} entries: ${other.name} drives for ${teamName(d.next!.teamId)}.`,
        futureEffects: `The ${season} offseason asks whether ${d.name} stays.`,
        personId: d.id, person2Id: other.id, teamId: other.next!.teamId,
        influences: evidence(d, other),
        change: { lineup: "SWAP", season, driverId: d.id, otherDriverId: other.id },
      },
      d.id, other.id,
    );
    changes++;
  }

  // 3b. Grand National drivers earn Cup opportunities: a seat a struggling Cup driver leaves, or a part-time schedule.
  let promotions = 0;
  const ranked = (input.prospects ?? [])
    .map((p) => ({ p, strength: promotionStrength(p) }))
    .filter(({ p, strength }) => strength > 0 && !used.has(p.id) && p.cupNextRaces < Math.max(MIN_STARTS, Math.ceil(input.races * 0.5)))
    .sort((a, b) => b.strength - a.strength || a.p.id.localeCompare(b.p.id));
  for (const { p, strength } of ranked) {
    if (promotions >= MAX_PROMOTIONS) break;
    if (!rng.chance(promotionChance(strength, p.position))) continue;
    const record = `${line(p.form)}${p.position ? `, ${ordinal(p.position)} in the ${p.series} standings` : ""}`;
    const seats = drivers
      .filter((o) => o.id !== p.id && !used.has(o.id) && o.next?.teamId && o.nextRaces >= MIN_STARTS && o.universe.starts >= MIN_STARTS)
      .filter((o) => formOf(o.universe) < 40 && surprise(o) < 0 && !ownsRide(o, o.next))
      .map((o) => ({ item: o, weight: 45 - formOf(o.universe) + teamForm(o.next!.teamId) / 5 }));
    const other = seats.length ? rng.weighted(seats) : null;
    if (other) {
      add(
        {
          kind: "DRIVER_TEAM_CHANGE",
          title: `${p.name} moves up to Cup with ${teamName(other.next!.teamId)} for ${season}`,
          whatHappened: `${p.name} had a strong ${year} ${p.series} season in this universe (${record}). ${other.name} struggled in Cup (${line(other.universe)}; in reality ${line(other.real)}).`,
          rationale: `Success in the ${p.series} Series is how a driver earns a Cup chance. ${teamName(other.next!.teamId)} had reason to try the driver in form.`,
          immediateEffects: `${p.name} takes ${other.name}'s ${teamName(other.next!.teamId)} car${other.next!.carNumber ? ` (No. ${other.next!.carNumber})` : ""} for ${season}; ${other.name} loses those entries. ${p.name}'s ${p.series} entries stay: remove them separately if the move is full-time.`,
          futureEffects: `The ${season} offseason asks whether ${p.name} keeps the ride.`,
          personId: p.id, person2Id: other.id, teamId: other.next!.teamId,
          influences: { [p.name]: { [`${year} ${p.series}`]: record }, [other.name]: { [`${year} in this universe`]: line(other.universe), [`${year} in reality`]: line(other.real) } },
          change: { lineup: "SEAT", season, driverId: p.id, teamId: other.next!.teamId!, carNumber: other.next!.carNumber },
        },
        p.id, other.id,
      );
    } else {
      const team = p.teamName ?? "an unrecorded team";
      add(
        {
          kind: "TEAM_ENTRY",
          title: `${p.name} gets a Cup chance: ${PROMOTION_RACES} races in ${season}`,
          whatHappened: `${p.name} had a strong ${year} ${p.series} season in this universe (${record}).`,
          rationale: `Success in the ${p.series} Series is how a driver earns a Cup chance. No Cup seat opened up, so the opportunity is a part-time schedule with ${team}.`,
          immediateEffects: `${p.name} is entered in ${PROMOTION_RACES} ${season} Cup races, spread over the schedule, with ${team}${p.ride?.carNumber ? ` (No. ${p.ride.carNumber})` : ""}. The ${p.series} schedule is unchanged.`,
          futureEffects: `The ${season} offseason weighs the Cup starts and the ${p.series} season together.`,
          personId: p.id, person2Id: null, teamId: p.ride?.teamId ?? null,
          influences: { [p.name]: { [`${year} ${p.series}`]: record, strength: Math.round(strength) } },
          change: { lineup: "ADD", season, driverId: p.id, teamId: p.ride?.teamId ?? null, carNumber: p.ride?.carNumber ?? null, manufacturerId: p.ride?.manufacturerId ?? null, races: PROMOTION_RACES },
        },
        p.id,
      );
    }
    promotions++;
  }

  // 4. Teams that fell well short of their real season cut a car or close.
  for (const t of [...teams.values()].sort((a, b) => a.id.localeCompare(b.id))) {
    if (used.has(t.id) || !t.real || !t.nextCars.length || t.universe.starts < regular) continue;
    const form = formOf(t.universe);
    if (form > 38 || form - formOf(t.real) > -10 || !rng.chance(0.5)) continue;
    const affected = drivers.filter((d) => d.next?.teamId === t.id);
    if (affected.some((d) => used.has(d.id))) continue;
    // Only a car with a known number can be told apart from the others.
    const numbered = t.nextCars.filter((c) => c.carNumber != null).sort((a, b) => a.races - b.races);
    const cut = t.nextCars.length > 1 ? numbered[0] : null;
    if (cut === undefined) continue;
    const losing = cut ? affected.filter((d) => d.next!.carNumber === cut.carNumber) : affected;
    add(
      {
        kind: "TEAM_CLOSURE",
        title: cut ? `${t.name} drops its No. ${cut.carNumber} car for ${season}` : `${t.name} does not return for ${season}`,
        whatHappened: `${t.name} had a poor ${year} in this universe (${line(t.universe)}; in reality ${line(t.real)}).`,
        rationale: "Results this far below the real season would have meant less prize money and fewer reasons for sponsors to stay.",
        immediateEffects: `${cut ? "That car's" : "The team's"} ${season} entries are removed.${losing.length ? ` Without a ride: ${losing.map((d) => d.name).join(", ")}.` : ""}`,
        futureEffects: `The real ${season + 1} lineup is unaffected unless you change it too.`,
        personId: null, person2Id: null, teamId: t.id,
        influences: { [t.name]: { [`${year} in this universe`]: line(t.universe), [`${year} in reality`]: line(t.real) } },
        change: { lineup: "WITHDRAW_TEAM", season, teamId: t.id, carNumber: cut?.carNumber ?? null },
      },
      t.id, ...losing.map((d) => d.id),
    );
  }
  // 5. Retirements: older drivers, and long careers fading, may call it a day.
  // Only drivers the real lineup still has racing (the others leave anyway).
  // A proposal only: the owner approves every retirement.
  let retirements = 0;
  for (const d of drivers) {
    if (retirements >= MAX_RETIREMENTS) break;
    if (used.has(d.id) || !d.next || d.universe.starts < 1) continue;
    const p = retirementChance(d);
    if (p <= 0 || !rng.chance(p)) continue;
    const why = [
      d.age != null ? `${d.name} was ${d.age} at the end of ${year}` : null,
      d.seasons ? `${plural(d.seasons, "season")} in the premier series` : null,
      `${year} in this universe: ${line(d.universe)}`,
    ].filter(Boolean);
    add(
      {
        kind: "DRIVER_RETIREMENT",
        title: `${d.name} retires after the ${year} season`,
        whatHappened: `${why.join("; ")}.`,
        rationale: `${d.age != null && d.age >= 45 ? "Age" : "A fading season late in a career"} makes retirement plausible (chance ${Math.round(p * 100)}% this offseason). The real ${season} lineup still has ${d.name} racing, so this is a difference from reality: check the history before approving.`,
        immediateEffects: `${d.name} is withdrawn from every ${season} race and every later race still to be run, and cannot be entered again.`,
        futureEffects: `${d.name}'s rides go to whoever the lineup has next; later offseasons leave ${d.name} out. A retirement article is published when it is approved.`,
        personId: d.id, person2Id: null, teamId: d.next.teamId,
        influences: evidence(d),
        change: { lineup: "RETIRE", season, driverId: d.id },
      },
      d.id,
    );
    retirements++;
  }
  // 6. Owners: a team whose owner has died, a struggling team, or an ageing
  // owner may be sold or close for good. A buyer is always a real person
  // already in the sport: the team's own driver in form, or the owner of a
  // team that did well. Proposals only: the owner of this archive approves
  // every sale and closure.
  const ownerOfOther = new Map<string, SillyTeam>();
  for (const t of teams.values()) for (const o of t.owners ?? []) if (!o.dead) ownerOfOther.set(o.id, t);
  let deals = 0;
  for (const t of [...teams.values()].sort((a, b) => a.id.localeCompare(b.id))) {
    if (deals >= MAX_OWNER_CHANGES) break;
    const owners = t.owners ?? [];
    if (used.has(t.id) || !owners.length || !t.nextCars.length || t.universe.starts < 1) continue;
    const form = formOf(t.universe);
    const gone = owners.every((o) => o.dead);
    const oldest = Math.max(...owners.map((o) => o.age ?? 0));
    const p = teamChangeChance({ ownerDead: gone, ownerAge: oldest || null, form, starts: t.universe.starts, regular });
    if (p <= 0 || !rng.chance(p)) continue;
    const affected = drivers.filter((d) => d.next?.teamId === t.id);
    if (affected.some((d) => used.has(d.id))) continue;
    // Buyers: its own driver in form (not owning another team), or an owner whose team did well.
    const ownDrivers = drivers
      .filter((d) => d.ride?.teamId === t.id && !owners.some((o) => o.id === d.id) && !ownerOfOther.has(d.id) && !used.has(d.id) && d.universe.starts >= MIN_STARTS && formOf(d.universe) >= 50)
      .map((d) => ({ item: { id: d.id, name: d.name, why: `${d.name} drove for the team in ${year} (${line(d.universe)})` }, weight: formOf(d.universe) - 45 }));
    const otherOwners = [...teams.values()]
      .filter((o) => o.id !== t.id && !used.has(o.id) && o.universe.starts >= regular && formOf(o.universe) >= 55)
      .flatMap((o) => (o.owners ?? []).filter((x) => !x.dead && !owners.some((y) => y.id === x.id)).map((x) => ({ item: { id: x.id, name: x.name, why: `${x.name}'s ${o.name} did well in ${year} (${line(o.universe)})` }, weight: formOf(o.universe) - 50 })));
    const buyers = [...ownDrivers, ...otherOwners].filter((b) => b.weight > 0);
    const sell = buyers.length > 0 && (gone || form >= 30 ? rng.chance(0.7) : rng.chance(0.4));
    const sellers = owners.map((o) => o.name).join(" and ");
    const reason = gone
      ? `${sellers} died during ${year}${owners.length > 1 ? " (all its owners)" : ""}`
      : form < 35
        ? `${t.name} had a poor ${year} in this universe (${line(t.universe)})`
        : `${sellers} ${owners.length > 1 ? "were" : "was"} ${oldest} at the end of ${year}`;
    if (sell) {
      const b = rng.weighted(buyers);
      add(
        {
          kind: "TEAM_SALE",
          title: `${b.name} buys ${t.name} for ${season}`,
          whatHappened: `${reason}. ${b.why}.`,
          rationale: `${gone ? "The team needs a new owner to continue." : form < 35 ? "A struggling team is a reason to sell." : "An ageing owner is a reason to sell."} The buyer is a real person already in the sport; the sale itself is a difference from reality: check the history before approving. (Chance of a change this offseason ${Math.round(p * 100)}%.)`,
          immediateEffects: `${b.name} owns ${t.name} from ${season} on${gone ? "" : `; ${sellers}'s ownership ends after ${year}`}. Its cars, drivers and entries stay as they are.`,
          futureEffects: `Owner records and the owners' championship follow the new owner. A news article is published when it is approved.`,
          personId: b.id, person2Id: owners[0]?.id ?? null, teamId: t.id,
          influences: { [t.name]: { [`${year} in this universe`]: line(t.universe), [`${year} in reality`]: line(t.real) }, owners: owners.map((o) => `${o.name}${o.age != null ? `, ${o.age}` : ""}${o.dead ? " (died)" : ""}`) },
          change: { lineup: "SELL", season, teamId: t.id, buyerId: b.id },
        },
        t.id, b.id,
      );
    } else {
      add(
        {
          kind: "TEAM_CLOSURE",
          title: `${t.name} closes after the ${year} season`,
          whatHappened: `${reason}.${buyers.length ? "" : " Nobody in the sport was placed to buy it."}`,
          rationale: `${gone ? "Without its owner and without a buyer, the team stops." : "A team in this position may stop rather than be sold."} A difference from reality: the real ${season} lineup still has the team. Check the history before approving. (Chance of a change this offseason ${Math.round(p * 100)}%.)`,
          immediateEffects: `${t.name} is withdrawn from every ${season} race and every later race still to be run, and cannot be entered again.${affected.length ? ` Without a ride: ${affected.map((d) => d.name).join(", ")}.` : ""}`,
          futureEffects: "Its drivers need new rides (later offseasons can place them). A news article is published when it is approved.",
          personId: owners[0]?.id ?? null, person2Id: null, teamId: t.id,
          influences: { [t.name]: { [`${year} in this universe`]: line(t.universe), [`${year} in reality`]: line(t.real) }, owners: owners.map((o) => `${o.name}${o.age != null ? `, ${o.age}` : ""}${o.dead ? " (died)" : ""}`) },
          change: { lineup: "CLOSE", season, teamId: t.id },
        },
        t.id, ...affected.map((d) => d.id),
      );
    }
    deals++;
  }

  // 7. Sponsors: a sponsor leaves a struggling team (or racing, or after a
  // long time), and an approved sponsor from the register joins a team that
  // did well. Never an invented company. Proposals only.
  let sponsorChanges = 0;
  const leaving = new Set<string>();
  const sorted = [...teams.values()].sort((a, b) => a.id.localeCompare(b.id));
  for (const t of sorted) {
    if (sponsorChanges >= MAX_SPONSOR_CHANGES) break;
    if (used.has(t.id) || !t.nextCars.length) continue;
    const form = formOf(t.universe);
    for (const sp of t.sponsors ?? []) {
      if (used.has(sp.id) || sponsorChanges >= MAX_SPONSOR_CHANGES) continue;
      const p = sponsorLeaveChance({ sponsorEnds: sp.lastYear != null && sp.lastYear < season, form, starts: t.universe.starts, regular, seasons: season - sp.since });
      if (p <= 0 || !rng.chance(p)) continue;
      const why = sp.lastYear != null && sp.lastYear < season
        ? `${sp.name}'s years as a team sponsor end with ${sp.lastYear} in the sponsor register`
        : form < 35
          ? `${t.name} had a poor ${year} in this universe (${line(t.universe)})`
          : `${sp.name} had backed ${t.name} since ${sp.since}`;
      add(
        {
          kind: "SPONSORSHIP",
          title: `${sp.name} leaves ${t.name} after ${year}`,
          whatHappened: `${why}.`,
          rationale: `Sponsors pay for results and exposure; ${form < 35 ? "a poor season" : "a long deal ending"} is a reason to leave.. (Chance ${Math.round(p * 100)}%.)`,
          immediateEffects: `${sp.name} no longer backs ${t.name} from ${season}; its name comes off the team's entries in races still to be run.`,
          futureEffects: `Without a sponsor, the team's equipment is ${SPONSOR_LOSS_TEXT} for two seasons in simulations, unless another sponsor joins. A news article is published when it is approved.`,
          personId: null, person2Id: null, teamId: t.id,
          influences: { [t.name]: { [`${year} in this universe`]: line(t.universe), [`${year} in reality`]: line(t.real) }, sponsor: { name: sp.name, since: sp.since, lastYear: sp.lastYear } },
          change: { lineup: "SPONSOR_LEAVE", season, teamId: t.id, sponsorId: sp.id },
        },
        sp.id,
      );
      leaving.add(t.id);
      sponsorChanges++;
    }
  }
  const free = (input.sponsors ?? []).filter((sp) => sp.firstYear <= season && (sp.lastYear == null || sp.lastYear >= season)).sort((a, b) => a.id.localeCompare(b.id));
  for (const t of sorted) {
    if (sponsorChanges >= MAX_SPONSOR_CHANGES) break;
    if (used.has(t.id) || !t.nextCars.length) continue;
    if ((t.sponsors?.length ?? 0) > 0 && !leaving.has(t.id)) continue;
    const form = formOf(t.universe);
    if (t.universe.starts < regular || form < 55 || !rng.chance(form >= 70 ? 0.5 : 0.3)) continue;
    const options = free.filter((sp) => !used.has(sp.id));
    if (!options.length) break;
    const sp = rng.weighted(options.map((item) => ({ item, weight: 1 })));
    add(
      {
        kind: "SPONSORSHIP",
        title: `${sp.name} sponsors ${t.name} from ${season}`,
        whatHappened: `${t.name} did well in ${year} in this universe (${line(t.universe)}).`,
        rationale: `A successful team attracts sponsors. ${sp.name} is a real company from the sponsor register, approved for team sponsorship from ${sp.firstYear}; this deal itself is a difference from reality unless the history agrees.`,
        immediateEffects: `${sp.name} backs ${t.name} from ${season}; its name goes on the team's entries in races still to be run.`,
        futureEffects: `The team's equipment is ${SPONSOR_GAIN_TEXT} in simulations while the sponsor stays. A news article is published when it is approved.`,
        personId: null, person2Id: null, teamId: t.id,
        influences: { [t.name]: { [`${year} in this universe`]: line(t.universe), [`${year} in reality`]: line(t.real) }, sponsor: { name: sp.name, firstYear: sp.firstYear } },
        change: { lineup: "SPONSOR_JOIN", season, teamId: t.id, sponsorId: sp.id },
      },
      sp.id,
    );
    sponsorChanges++;
  }

  // 8. Manufacturers: a factory program withdraws (results poor, or the
  // make's years in the register end) or enters (a make winning without
  // one, a withdrawn make returning, or a make the register has in the sport
  // that did not race, by signing a team that did well). Real makes only;
  // proposals only.
  if (season >= FACTORY_ERA) {
    let makeChanges = 0;
    const makes = [...(input.makes ?? [])].sort((a, b) => a.id.localeCompare(b.id));
    const fmt = (m: SillyMake) => (m.raced ? line(m.universe) : "did not race");
    for (const m of makes) {
      if (makeChanges >= MAX_MAKE_CHANGES) break;
      if (used.has(m.id)) continue;
      const withdrawn = m.state?.move === "WITHDRAW";
      if (!withdrawn && m.raced) {
        const endsBefore = m.lastYear != null && m.lastYear < season;
        const p = withdrawChance({ endsBefore, inUniverseProgram: m.state?.move === "ENTER", form: formOf(m.universe), starts: m.universe.starts, regular: regular * 2, wins: m.universe.wins });
        if (p > 0 && rng.chance(p)) {
          add(
            {
              kind: "MANUFACTURER_CHANGE",
              title: `${m.name} withdraws its factory support after ${year}`,
              whatHappened: endsBefore ? `${m.name}'s years in the sport end with ${m.lastYear} in the manufacturer register.` : `${m.name} had a poor ${year} in this universe (${fmt(m)}).`,
              rationale: `${endsBefore ? "The make leaves the sport." : "A factory spends money on racing to win; a poor season is a reason to stop."}. (Chance ${Math.round(p * 100)}%.)`,
              immediateEffects: `From ${season}, ${m.name} cars have no factory backing in simulations. Teams may still run the make as privateers; their entries are unchanged.`,
              futureEffects: `In simulations from ${season}, ${m.name}'s engine performance and strength are ${FACTORY_EFFECT.strength} points lower and its reliability ${FACTORY_EFFECT.reliability} lower, until a factory return is approved. A news article is published when it is approved.`,
              personId: null, person2Id: null, teamId: null,
              influences: { [m.name]: { [`${year} in this universe`]: fmt(m), "factory in this universe": m.state ? `${m.state.move.toLowerCase()} from ${m.state.since}` : "as in history" } },
              change: { lineup: "MAKE_WITHDRAW", season, manufacturerId: m.id },
            },
            m.id,
          );
          makeChanges++;
          continue;
        }
      }
      if (m.state?.move === "ENTER") continue;
      // Entering: a make not racing needs years in the register that cover the season.
      const inYears = m.firstYear != null && m.firstYear <= season && (m.lastYear == null || m.lastYear >= season);
      if (!m.raced && !inYears) continue;
      if (m.lastYear != null && m.lastYear < season) continue;
      const p = enterChance({ raced: m.raced, form: formOf(m.universe), wins: m.universe.wins, starts: m.universe.starts, regular: regular * 2, withdrawnFor: withdrawn ? season - m.state!.since : null });
      if (p <= 0 || !rng.chance(p)) continue;
      // A make that did not race signs a team that did well and is not tied to a factory change.
      let signed: SillyTeam | null = null;
      if (!m.raced) {
        const candidates = sorted.filter((t) => !used.has(t.id) && t.nextCars.length && t.universe.starts >= regular && formOf(t.universe) >= 50 && t.makeId !== m.id);
        if (!candidates.length) continue;
        signed = rng.weighted(candidates.map((t) => ({ item: t, weight: formOf(t.universe) - 45 })));
      }
      add(
        {
          kind: "MANUFACTURER_CHANGE",
          title: signed ? `${m.name} enters with ${signed.name} for ${season}` : withdrawn ? `${m.name} returns with factory support for ${season}` : `${m.name} starts a factory program for ${season}`,
          whatHappened: signed ? `${signed.name} did well in ${year} in this universe (${line(signed.universe)}); ${m.name} did not race.` : `${m.name} in ${year} in this universe: ${fmt(m)}.${withdrawn ? ` It withdrew after ${m.state!.since - 1}.` : ""}`,
          rationale: `${signed ? `${m.name} is a real make in the register with years that cover ${season}.` : "A make that wins without factory money is a reason for the factory to invest."}. (Chance ${Math.round(p * 100)}%.)`,
          immediateEffects: signed ? `${signed.name}'s cars run ${m.name}s from ${season} on (races still to be run).` : `${m.name}'s teams keep their cars; the factory backs the make from ${season}.`,
          futureEffects: `In simulations from ${season}, ${m.name}'s engine performance and strength are ${FACTORY_EFFECT.strength} points higher and its reliability ${FACTORY_EFFECT.reliability} higher, until a withdrawal is approved. A news article is published when it is approved.`,
          personId: null, person2Id: null, teamId: signed?.id ?? null,
          influences: { [m.name]: { [`${year} in this universe`]: fmt(m), "factory in this universe": m.state ? `${m.state.move.toLowerCase()} from ${m.state.since}` : "as in history" }, ...(signed ? { [signed.name]: { [`${year} in this universe`]: line(signed.universe) } } : {}) },
          change: { lineup: "MAKE_ENTER", season, manufacturerId: m.id, teamId: signed?.id ?? null },
        },
        m.id, signed?.id ?? null,
      );
      makeChanges++;
    }
  }

  // 9. Rules: a make winning most races may be limited for a season; a team
  // winning a large share may bring rules that bring the cars closer.
  // (Points-system changes are the owner's own moves.) Proposals only.
  const rules = input.rules ?? [];
  const dominantMake = [...(input.makes ?? [])]
    .filter((m) => m.raced && !used.has(`rule-limit:${m.id}`) && m.universe.wins >= Math.max(5, Math.ceil(input.races * 0.5)))
    .sort((a, b) => b.universe.wins - a.universe.wins || a.id.localeCompare(b.id))[0];
  if (dominantMake && rng.chance(0.5)) {
    const share = Math.round((dominantMake.universe.wins / input.races) * 100);
    add(
      {
        kind: "RULE_CHANGE",
        title: `Engine rules limit ${dominantMake.name} for ${season}`,
        whatHappened: `${dominantMake.name} won ${dominantMake.universe.wins} of ${input.races} races (${share}%) in ${year} in this universe.`,
        rationale: "The sanctioning body has often changed engine rules to rein in a make that wins too much. A difference from reality unless the history agrees: check it before approving.",
        immediateEffects: `For ${season}, ${dominantMake.name}'s engine performance is ${-MAKE_LIMIT_EFFECT.enginePerformance!} points lower and its strength ${-MAKE_LIMIT_EFFECT.strength!} lower in simulations.`,
        futureEffects: "For one season only; another limit can be proposed if the make keeps dominating. A rule change article is published when it is approved.",
        personId: null, person2Id: null, teamId: null,
        influences: { [dominantMake.name]: { [`${year} in this universe`]: line(dominantMake.universe), "share of wins": `${share}%` } },
        change: { lineup: "RULE_MAKE_LIMIT", season, manufacturerId: dominantMake.id },
      },
      `rule-limit:${dominantMake.id}`,
    );
  }
  const recentParity = rules.some((r) => r.kind === "PARITY" && r.year >= season - 3);
  const dominantTeam = recentParity ? undefined : sorted
    .filter((t) => t.universe.wins >= Math.max(5, Math.ceil(input.races * 0.4)))
    .sort((a, b) => b.universe.wins - a.universe.wins || a.id.localeCompare(b.id))[0];
  if (dominantTeam && !used.has("rule-parity") && rng.chance(0.35)) {
    const share = Math.round((dominantTeam.universe.wins / input.races) * 100);
    add(
      {
        kind: "RULE_CHANGE",
        title: `New rules to close the gap between the cars from ${season}`,
        whatHappened: `${dominantTeam.name} won ${dominantTeam.universe.wins} of ${input.races} races (${share}%) in ${year} in this universe.`,
        rationale: "Rules that limit what teams may change on their cars bring the field closer when one team's equipment is far ahead. A difference from reality unless the history agrees: check it before approving.",
        immediateEffects: `From ${season}, equipment counts ${PARITY_STEP} points less in simulations (the era's equipment weight; not below ${PARITY_FLOOR}).`,
        futureEffects: "The rules stay in force. A rule change article is published when it is approved.",
        personId: null, person2Id: null, teamId: dominantTeam.id,
        influences: { [dominantTeam.name]: { [`${year} in this universe`]: line(dominantTeam.universe), "share of wins": `${share}%` } },
        change: { lineup: "RULE_PARITY", season },
      },
      "rule-parity",
    );
  }

  // 10. Tracks: a track where a driver died this season, or that the
  // register says has closed, may leave the schedule; a real track that
  // raced before, or that the register says is open and that the real
  // schedule has a few years later, may join it. Proposals only.
  const sch = input.schedule;
  if (sch) {
    let leaves = 0;
    for (const t of [...sch.next].sort((a, b) => a.id.localeCompare(b.id))) {
      if (leaves >= 2 || used.has(t.id)) continue;
      const closed = t.closedYear != null && t.closedYear < season;
      const deaths = sch.deaths.filter((d) => d.trackId === t.id);
      if (!closed && !(deaths.length && rng.chance(0.4))) continue;
      add(
        {
          kind: "TRACK_CHANGE",
          title: `${t.name} is not on the ${season} schedule`,
          whatHappened: closed ? `The track register gives ${t.name} as closed in ${t.closedYear}.` : `${deaths.map((d) => d.driverName).join(" and ")} died at ${t.name} in ${year} in this universe.`,
          rationale: closed ? "A closed track cannot hold a race." : "A fatal accident can lead promoters or the sanctioning body to drop a track. A difference from reality unless the history agrees: check it before approving.",
          immediateEffects: `${t.name}'s ${season} races are cancelled (not held in this universe); the other races are renumbered.`,
          futureEffects: "Only this season: later seasons keep their schedules unless changed too. A news article is published when it is approved.",
          personId: null, person2Id: null, teamId: null,
          influences: { [t.name]: { deaths: deaths.map((d) => d.driverName), closed: t.closedYear } },
          change: { lineup: "TRACK_LEAVE", season, trackId: t.id },
        },
        t.id,
      );
      leaves++;
    }
    let joins = 0;
    for (const c of [...sch.candidates].sort((a, b) => a.id.localeCompare(b.id))) {
      if (joins >= 2 || used.has(c.id)) continue;
      if (!rng.chance(c.why === "RETURN" ? 0.12 : 0.1)) continue;
      add(
        {
          kind: "TRACK_CHANGE",
          title: `${c.name} joins the ${season} schedule`,
          whatHappened: c.why === "RETURN" ? `${c.name} last held a race in the series in ${c.lastYear}.` : `${c.name} is open by ${season} in the track register; the real schedule has it from ${c.laterYear}.`,
          rationale: `A real track${c.why === "EARLY" ? " joining earlier than in history" : " returning"}. A difference from reality: check it before approving.`,
          immediateEffects: `A race at ${c.name} (${c.raceName}${c.laps ? `, ${c.laps} laps` : ""}) is added on ${c.date}, entered with the field of the race before it; the season's races are renumbered.`,
          futureEffects: "Only this season: later seasons keep their schedules unless changed too. A news article is published when it is approved.",
          personId: null, person2Id: null, teamId: null,
          influences: { [c.name]: { lastRaced: c.lastYear, realScheduleFrom: c.laterYear } },
          change: { lineup: "TRACK_JOIN", season, trackId: c.id, date: c.date, laps: c.laps, name: c.raceName },
        },
        c.id,
      );
      joins++;
    }
  }

  // 12. Teams switching makes: a team whose make's factory withdrew in this
  // universe, or a team that struggled while another make did clearly better,
  // may switch to the make doing best. Real makes in the register's years
  // only. Proposals only.
  const raced = (input.makes ?? []).filter((m) => m.raced && (m.firstYear == null || m.firstYear <= season) && (m.lastYear == null || m.lastYear >= season) && m.state?.move !== "WITHDRAW");
  const makeById = new Map((input.makes ?? []).map((m) => [m.id, m]));
  let switches = 0;
  for (const t of sorted) {
    if (switches >= MAX_MAKE_SWITCHES) break;
    if (used.has(t.id) || used.has(`switch:${t.id}`) || !t.nextCars.length || t.universe.starts < regular) continue;
    const cur = t.makeId ? makeById.get(t.makeId) : undefined;
    const best = raced.filter((m) => m.id !== t.makeId).sort((a, b) => formOf(b.universe) - formOf(a.universe) || a.id.localeCompare(b.id))[0];
    if (!best) continue;
    const withdrawn = cur?.state?.move === "WITHDRAW";
    const gap = cur ? formOf(best.universe) - formOf(cur.universe) : 0;
    const struggling = formOf(t.universe) < 40 && cur != null && cur.raced && gap >= 8;
    const p = withdrawn ? 0.3 : struggling ? 0.12 : 0;
    if (!p || !rng.chance(p)) continue;
    add(
      {
        kind: "MANUFACTURER_CHANGE",
        title: `${t.name} switches to ${best.name} for ${season}`,
        whatHappened: withdrawn
          ? `${cur!.name}'s factory program withdrew in this universe (from ${cur!.state!.since}).`
          : `${t.name} had a poor ${year} in this universe (${line(t.universe)}); ${cur!.name} ran ${line(cur!.universe)}, ${best.name} ${line(best.universe)}.`,
        rationale: `${withdrawn ? "Without factory support, a team looks for a make that has it" : "A struggling team may change to the make that is winning"}.. (Chance ${Math.round(p * 100)}%.)`,
        immediateEffects: `${t.name}'s cars run as ${best.name}s in races still to be run from ${season}${cur ? ` (instead of ${cur.name}s)` : ""}.`,
        futureEffects: `In simulations the team's cars use ${best.name}'s ratings. Later seasons whose entries are already in the archive switch too. A news article is published when it is approved.`,
        personId: null, person2Id: null, teamId: t.id,
        influences: { [t.name]: { [`${year} in this universe`]: line(t.universe) }, ...(cur ? { [cur.name]: { [`${year} in this universe`]: line(cur.universe), factory: cur.state?.move ?? "as in history" } } : {}), [best.name]: { [`${year} in this universe`]: line(best.universe) } },
        change: { lineup: "TEAM_MAKE_SWITCH", season, teamId: t.id, fromManufacturerId: cur?.id ?? null, toManufacturerId: best.id },
      },
      `switch:${t.id}`,
    );
    switches++;
  }

  // 11. Crew chiefs: one may leave a team after a poor season (and may be
  // hired by a team that did well and has none on record). Only real people from
  // the register. Proposals only. Free crew chiefs are hired in
  // crew-chief-hiring.ts.
  const chiefs = [...(input.crewChiefs ?? [])].sort((a, b) => a.id.localeCompare(b.id));
  const withChief = new Set(chiefs.map((c) => c.teamId));
  let chiefChanges = 0;
  const hiring = (except: string | null, minForm: number) =>
    sorted
      .filter((t) => t.id !== except && !withChief.has(t.id) && !used.has(`chief-team:${t.id}`) && !used.has(t.id) && t.nextCars.length && t.universe.starts >= regular && formOf(t.universe) >= minForm)
      .sort((a, b) => formOf(b.universe) - formOf(a.universe) || a.id.localeCompare(b.id))[0];
  const ratingText = (c: SillyChief) => (c.rating ? `${c.rating > 0 ? "+" : ""}${c.rating} preparation points (his rating from this universe's results)` : "no change yet (he has no rating from this universe's results)");
  for (const c of chiefs) {
    if (chiefChanges >= MAX_CHIEF_CHANGES) break;
    if (used.has(c.id)) continue;
    const from = teams.get(c.teamId);
    if (!from || used.has(from.id)) continue;
    const form = formOf(from.universe);
    const p = chiefLeaveChance({ form, starts: from.universe.starts, regular, seasons: c.since != null ? season - c.since : 0 });
    if (p <= 0 || !rng.chance(p)) continue;
    const to = rng.chance(0.4) ? hiring(from.id, 55) : undefined;
    add(
      {
        kind: "CREW_CHIEF_CHANGE",
        title: to ? `${c.name} moves from ${from.name} to ${to.name} for ${season}` : `${c.name} leaves ${from.name} after ${year}`,
        whatHappened: form < 40 ? `${from.name} had a poor ${year} in this universe (${line(from.universe)}).` : `${c.name} had been ${from.name}'s crew chief since ${c.since}.`,
        rationale: `A poor season, or a long time in one place, is a reason for a team and its crew chief to part${to ? `; ${to.name} did well (${line(to.universe)}) and has no crew chief on record` : ""}. (Chance ${Math.round(p * 100)}%.)`,
        immediateEffects: `${c.name} is no longer ${from.name}'s crew chief from ${season}${to ? ` and is ${to.name}'s` : ""}; the crew chief on the teams' entries in races still to be run is updated.`,
        futureEffects: `In simulations, ${from.name} loses ${ratingText(c)}${to ? `, and ${to.name} gains it` : ""}. A news article is published when it is approved.`,
        personId: c.id, person2Id: null, teamId: to?.id ?? from.id,
        influences: { [from.name]: { [`${year} in this universe`]: line(from.universe) }, ...(to ? { [to.name]: { [`${year} in this universe`]: line(to.universe) } } : {}), crewChief: { name: c.name, since: c.since, rating: c.rating } },
        change: { lineup: "CREW_CHIEF_MOVE", season, personId: c.id, fromTeamId: from.id, toTeamId: to?.id ?? null },
      },
      c.id,
      to ? `chief-team:${to.id}` : null,
    );
    chiefChanges++;
  }
  return out;
}

const MAX_MAKE_CHANGES = 2;

const MAX_SPONSOR_CHANGES = 4;
const SPONSOR_GAIN_TEXT = `${SPONSOR_GAIN} points better (out of 100)`;
const SPONSOR_LOSS_TEXT = `${SPONSOR_LOSS} points worse (out of 100)`;

/** The chance a sponsor leaves a team this offseason. */
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

/**
 * How strongly a second-series season argues for a Cup chance: form above 55
 * (a solid regular runs about 45-50), more for a title or a top-three finish.
 * 0 = no case (too few starts or ordinary results).
 */
export function promotionStrength(p: Pick<SillyProspect, "form" | "position" | "races">): number {
  if (p.form.starts < Math.max(MIN_STARTS, Math.ceil(p.races * 0.4))) return 0;
  const bonus = p.position === 1 ? 12 : p.position != null && p.position <= 3 ? 6 : p.position != null && p.position <= 5 ? 3 : 0;
  const s = formOf(p.form) + bonus + Math.min(p.form.wins, 5) * 1.5 - 55;
  return s > 0 ? s : 0;
}

/** The chance a Cup team acts on it this offseason: a champion's case is hard to ignore. */
export function promotionChance(strength: number, position: number | null): number {
  const c = Math.min(0.9, strength / 20);
  return position === 1 ? Math.max(0.6, c) : c;
}

export function sponsorLeaveChance(s: { sponsorEnds: boolean; form: number; starts: number; regular: number; seasons: number }): number {
  if (s.sponsorEnds) return 1;
  let p = 0;
  if (s.starts >= s.regular && s.form < 35) p += s.form < 25 ? 0.4 : 0.25;
  if (s.seasons >= 6) p += 0.1;
  return Math.min(0.6, p);
}

const MAX_RETIREMENTS = 6;
const MAX_OWNER_CHANGES = 4;

/** The chance a team changes hands or closes this offseason. */
export function teamChangeChance(t: { ownerDead: boolean; ownerAge: number | null; form: number; starts: number; regular: number }): number {
  if (t.ownerDead) return 0.9;
  let p = 0;
  if (t.starts >= t.regular && t.form < 35) p += t.form < 25 ? 0.25 : 0.12;
  if (t.ownerAge != null && t.ownerAge >= 65) p += t.ownerAge >= 75 ? 0.25 : 0.1;
  return Math.min(0.6, p);
}

/** The chance a driver retires this offseason: by age, then form and wins. */
export function retirementChance(d: Pick<SillyDriver, "age" | "seasons" | "universe">): number {
  const age = d.age ?? null;
  let p = age == null ? ((d.seasons ?? 0) >= 12 ? 0.04 : 0) : age < 36 ? 0 : age < 40 ? 0.03 : age < 45 ? 0.07 : age < 50 ? 0.16 : age < 55 ? 0.32 : 0.55;
  if (p === 0) return 0;
  const form = formOf(d.universe);
  p *= form < 30 ? 1.8 : form < 45 ? 1.2 : form > 60 ? 0.5 : 1;
  if (d.universe.wins > 0) p *= 0.5;
  return Math.min(0.8, p);
}
