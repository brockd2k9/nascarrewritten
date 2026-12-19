/**
 * Cross-season continuity checker. Pure: it examines a loaded snapshot of
 * the archive (see world.ts) and reports findings. It never changes data —
 * resolving a finding is always an explicit, audited administrative
 * decision (correct the record, or approve a documented exception).
 *
 * Levels:
 * - error:   the records contradict each other or established canon
 *            (e.g. a driver racing before birth, a team before it formed).
 * - warning: probably wrong, or needs a decision (e.g. a start after a
 *            recorded retirement with no comeback, a proposed divergence
 *            still affecting the season).
 * - info:    incomplete information worth knowing about (missing dates,
 *            unpublished results, makes with no established participation).
 *
 * Every finding has a stable `key` built from its rule and the records it
 * concerns, so an approved ContinuityException keeps matching it on later
 * runs. Keys never include free text.
 */

export type Level = "error" | "warning" | "info";
export type RefKind = "person" | "team" | "track" | "manufacturer" | "carModel" | "race" | "season" | "plan" | "divergence" | "content" | "storyline";

export interface Ref {
  kind: RefKind;
  id: string;
  label: string;
}

export interface Finding {
  key: string;
  code: RuleCode;
  level: Level;
  year: number | null;
  message: string;
  refs: Ref[];
  excepted?: boolean;
}

export type RuleCode = keyof typeof RULES;

/** Every rule the checker knows, with its level and a short description (shown in the admin). */
export const RULES = {
  DRIVER_BEFORE_BIRTH: { level: "error", label: "Driver entered before birth" },
  DRIVER_AFTER_DEATH: { level: "error", label: "Driver entered after death" },
  DRIVER_AGE: { level: "warning", label: "Driver unusually young or old" },
  START_BEFORE_DEBUT: { level: "error", label: "Start before established debut" },
  DEBUT_NOT_IN_RECORDS: { level: "warning", label: "Established debut has no start in that season" },
  START_AFTER_RETIREMENT: { level: "warning", label: "Start after retirement with no comeback" },
  TEAM_BEFORE_FOUNDED: { level: "error", label: "Team entered before it was formed" },
  TEAM_AFTER_CLOSED: { level: "error", label: "Team entered after it closed" },
  TEAM_OWNERSHIP_GAP: { level: "warning", label: "No ownership covering a season the team raced" },
  OWNER_AFTER_DEATH: { level: "warning", label: "Ownership starts after the owner's death" },
  TRACK_BEFORE_OPEN: { level: "error", label: "Race at a track before it opened" },
  TRACK_AFTER_CLOSE: { level: "error", label: "Race at a track after it closed" },
  LAYOUT_WRONG_TRACK: { level: "error", label: "Layout belongs to a different track" },
  LAYOUT_OUT_OF_RANGE: { level: "warning", label: "Layout used outside its configuration years" },
  MAKE_OUTSIDE_PARTICIPATION: { level: "error", label: "Manufacturer outside its participation years" },
  MAKE_NOT_ESTABLISHED: { level: "info", label: "Manufacturer participation years not established" },
  MODEL_WRONG_MAKE: { level: "error", label: "Car model belongs to a different manufacturer" },
  MODEL_OUT_OF_RANGE: { level: "warning", label: "Car model outside its model years" },
  CHAMPION_MISMATCH: { level: "error", label: "Calculated champion differs from approved canon" },
  TITLE_TIED: { level: "error", label: "Championship tied after all tiebreakers — administrator ruling required" },
  RUNNER_UP_MISMATCH: { level: "error", label: "Calculated runner-up differs from approved canon" },
  PLANNED_POSITION_MISMATCH: { level: "warning", label: "Calculated position differs from planned standings" },
  PLANNED_DRIVER_INELIGIBLE: { level: "error", label: "Planned driver not eligible that season" },
  PLANNED_CHAMPION_NO_STARTS: { level: "error", label: "Planned champion has no starts in the entered results" },
  RACE_COUNT_MISMATCH: { level: "warning", label: "Number of points races differs from the plan" },
  RACE_DATE_WRONG_YEAR: { level: "error", label: "Race dated outside its season" },
  RACE_AFTER_CUTOFF: { level: "error", label: "Race after the archive's current date" },
  RACE_ORDER: { level: "warning", label: "Race sequence disagrees with dates" },
  DRIVER_DOUBLE_BOOKED: { level: "warning", label: "Driver started two races on the same day" },
  RACE_NO_DATE: { level: "info", label: "Race has no date" },
  NO_POINTS_SYSTEM: { level: "warning", label: "Season has no points system" },
  POINTS_SYSTEM_DIFFERS_FROM_PLAN: { level: "warning", label: "Season points system differs from the plan" },
  POINTS_SYSTEM_CHANGE: { level: "info", label: "Points system changed from the previous season" },
  RESULTS_NOT_ENTERED: { level: "info", label: "Completed race without results" },
  RESULTS_UNPUBLISHED: { level: "info", label: "Results entered but not published" },
  QUALIFYING_MISSING: { level: "info", label: "No qualifying information" },
  CONTENT_NEEDS_REVIEW: { level: "warning", label: "Published text needs review after a data change" },
  PROPOSED_DIVERGENCE: { level: "warning", label: "Unapproved alternate-history decision affects the season" },
  UNREVIEWED_CANON: { level: "info", label: "Season's canon classification not reviewed" },
  INVENTED_UNEXPLAINED: { level: "error", label: "Invented record with no approved decision explaining it" },
  ALTERED_UNEXPLAINED: { level: "warning", label: "Altered record with no approved decision explaining it" },
  PROPOSED_STORYLINE: { level: "warning", label: "Unapproved storyline runs through the season" },
  STORYLINE_NOT_CARRIED: { level: "warning", label: "Open storyline not addressed by the next season's plan" },
} as const satisfies Record<string, { level: Level; label: string }>;

// ───────────── the world snapshot ─────────────

export interface WPerson {
  id: string;
  /** HISTORICAL, ALTERED, INVENTED or UNREVIEWED (absent = not loaded). */
  canonStatus?: string;
  /** True when an approved alternate-history decision is linked to it. */
  explained?: boolean;
  name: string;
  birthDate: Date | null;
  /** True when only the year (or less) of birth is known. */
  birthYearOnly: boolean;
  deathDate: Date | null;
  deathYearOnly: boolean;
  debutYear: number | null;
  retirementYears: number[];
  comebackYears: number[];
}
export interface WTeam {
  id: string;
  /** HISTORICAL, ALTERED, INVENTED or UNREVIEWED (absent = not loaded). */
  canonStatus?: string;
  /** True when an approved alternate-history decision is linked to it. */
  explained?: boolean;
  name: string;
  foundedYear: number | null;
  closedYear: number | null;
  ownerships: { personId: string; startYear: number | null; endYear: number | null }[];
}
export interface WTrack {
  id: string;
  /** HISTORICAL, ALTERED, INVENTED or UNREVIEWED (absent = not loaded). */
  canonStatus?: string;
  /** True when an approved alternate-history decision is linked to it. */
  explained?: boolean;
  name: string;
  openedYear: number | null;
  closedYear: number | null;
}
export interface WLayout {
  id: string;
  trackId: string;
  name: string;
  validFrom: number | null;
  validTo: number | null;
}
export interface WMake {
  id: string;
  /** HISTORICAL, ALTERED, INVENTED or UNREVIEWED (absent = not loaded). */
  canonStatus?: string;
  /** True when an approved alternate-history decision is linked to it. */
  explained?: boolean;
  name: string;
  firstYear: number | null;
  lastYear: number | null;
}
export interface WModel {
  id: string;
  manufacturerId: string;
  name: string;
  firstYear: number | null;
  lastYear: number | null;
}
export interface WSeason {
  id: string;
  year: number;
  driverPointsSystemId: string | null;
  scheduledRaceCount: number | null;
  canonStatus: string;
}
export interface WRace {
  id: string;
  year: number;
  name: string;
  sequence: number;
  date: Date | null;
  /** DAY, MONTH, YEAR or UNKNOWN */
  datePrecision: string;
  status: string;
  resultsState: string;
  countsForPoints: boolean;
  trackId: string;
  layoutId: string | null;
  hasQualifying: boolean;
}
export interface WEntry {
  raceId: string;
  driverId: string | null;
  teamId: string | null;
  manufacturerId: string | null;
  carModelId: string | null;
  isStart: boolean;
}
export interface WFinal {
  year: number;
  position: number;
  /** Set for the driver championship. */
  driverId: string | null;
  /** Default DRIVER. */
  championship?: "DRIVER" | "OWNER";
  /** Owner championship: the team of the owner + car entry. */
  teamId?: string | null;
  carNumber?: string | null;
}
export interface WPlan {
  id: string;
  year: number;
  status: "DRAFT" | "APPROVED";
  plannedRaceCount: number | null;
  pointsSystemId: string | null;
  standings: { position: number; personId: string }[];
  /** Storylines the plan addresses (plan items linked to a storyline). */
  storylineIds?: string[];
}
export interface WStoryline {
  id: string;
  title: string;
  decision: "PROPOSED" | "APPROVED" | "REJECTED";
  startYear: number;
  endYear: number | null;
  beatYears: number[];
}
export interface WDivergence {
  id: string;
  title: string;
  year: number | null;
  affectedYears: number[];
  decision: "PROPOSED" | "APPROVED" | "REJECTED";
}
export interface WContent {
  id: string;
  title: string;
  year: number | null;
  needsReview: boolean;
}

export interface World {
  /** The universe's current date: nothing may happen after it. */
  cutoff: Date;
  people: WPerson[];
  teams: WTeam[];
  tracks: WTrack[];
  layouts: WLayout[];
  makes: WMake[];
  models: WModel[];
  seasons: WSeason[];
  races: WRace[];
  entries: WEntry[];
  finals: WFinal[];
  plans: WPlan[];
  divergences: WDivergence[];
  content: WContent[];
  storylines?: WStoryline[];
  pointsSystemNames: Map<string, string>;
}

export interface CheckOptions {
  yearFrom?: number | null;
  yearTo?: number | null;
  /** findingKeys with an approved exception. */
  exceptions?: ReadonlySet<string>;
}

export interface CheckResult {
  findings: Finding[];
  counts: { errors: number; warnings: number; infos: number; excepted: number };
}

// ───────────── helpers ─────────────

const yearOf = (d: Date | null) => (d ? d.getUTCFullYear() : null);

function keyOf(code: RuleCode, year: number | null, ...ids: (string | number | null | undefined)[]) {
  return [code, year ?? "-", ...ids.map((i) => i ?? "-")].join(":");
}

/** Age in whole years on a date (or at mid-season when only the year is known). */
function ageAt(birth: Date, when: Date) {
  let a = when.getUTCFullYear() - birth.getUTCFullYear();
  const m = when.getUTCMonth() - birth.getUTCMonth();
  if (m < 0 || (m === 0 && when.getUTCDate() < birth.getUTCDate())) a--;
  return a;
}

function plural(n: number, w: string) {
  return `${n} ${w}${n === 1 ? "" : "s"}`;
}

// ───────────── the checker ─────────────

export function checkContinuity(world: World, opts: CheckOptions = {}): CheckResult {
  const out: Finding[] = [];
  const add = (code: RuleCode, year: number | null, message: string, refs: Ref[], ...keyIds: (string | number | null | undefined)[]) => {
    out.push({ key: keyOf(code, year, ...keyIds), code, level: RULES[code].level, year, message, refs });
  };

  const people = new Map(world.people.map((p) => [p.id, p]));
  const teams = new Map(world.teams.map((t) => [t.id, t]));
  const tracks = new Map(world.tracks.map((t) => [t.id, t]));
  const layouts = new Map(world.layouts.map((l) => [l.id, l]));
  const makes = new Map(world.makes.map((m) => [m.id, m]));
  const models = new Map(world.models.map((m) => [m.id, m]));
  const races = new Map(world.races.map((r) => [r.id, r]));
  const pRef = (id: string): Ref => ({ kind: "person", id, label: people.get(id)?.name ?? "Unknown person" });
  const rRef = (r: WRace): Ref => ({ kind: "race", id: r.id, label: `${r.year} ${r.name}` });

  // ── per entry: people, teams, makes, models ──
  /** person -> years with a start */
  const startYears = new Map<string, Set<number>>();
  /** dedupe "once per person/team/make per year" findings */
  const seen = new Set<string>();
  const once = (k: string) => (seen.has(k) ? false : (seen.add(k), true));
  /** person|date -> races started that day */
  const startsByDay = new Map<string, WRace[]>();

  for (const e of world.entries) {
    const race = races.get(e.raceId);
    if (!race) continue;
    const y = race.year;
    const when = race.date && race.datePrecision === "DAY" ? race.date : null;

    if (e.driverId) {
      const p = people.get(e.driverId);
      if (p) {
        if (e.isStart) {
          if (!startYears.has(p.id)) startYears.set(p.id, new Set());
          startYears.get(p.id)!.add(y);
          if (when) {
            const k = `${p.id}|${when.toISOString().slice(0, 10)}`;
            const list = startsByDay.get(k) ?? [];
            if (!list.includes(race)) list.push(race);
            startsByDay.set(k, list);
          }
        }
        const by = yearOf(p.birthDate);
        if (by != null) {
          const before = when && !p.birthYearOnly ? when < p.birthDate! : y < by;
          if (before) add("DRIVER_BEFORE_BIRTH", y, `${p.name} is entered in the ${y} ${race.name} but was born in ${by}.`, [pRef(p.id), rRef(race)], p.id, race.id);
          else if (once(`age|${p.id}|${y}`)) {
            const age = when && !p.birthYearOnly ? ageAt(p.birthDate!, when) : y - by;
            if (age < 14 || age > 75)
              add("DRIVER_AGE", y, `${p.name} would be about ${age} during the ${y} season.`, [pRef(p.id)], p.id);
          }
        }
        const dy = yearOf(p.deathDate);
        if (dy != null) {
          const after = when && !p.deathYearOnly ? when > p.deathDate! : y > dy;
          if (after) add("DRIVER_AFTER_DEATH", y, `${p.name} is entered in the ${y} ${race.name} but died in ${dy}.`, [pRef(p.id), rRef(race)], p.id, race.id);
        }
        if (e.isStart && p.debutYear != null && y < p.debutYear && once(`debut|${p.id}|${y}`)) {
          add("START_BEFORE_DEBUT", y, `${p.name} starts in ${y}, before the established debut season ${p.debutYear}.`, [pRef(p.id), rRef(race)], p.id);
        }
        if (e.isStart && once(`ret|${p.id}|${y}`)) {
          const ret = p.retirementYears.filter((r) => r < y).sort((a, b) => b - a)[0];
          if (ret != null && !p.comebackYears.some((c) => c > ret && c <= y)) {
            add("START_AFTER_RETIREMENT", y, `${p.name} starts in ${y} after retiring in ${ret}, with no comeback recorded.`, [pRef(p.id)], p.id);
          }
        }
      }
    }

    if (e.teamId) {
      const t = teams.get(e.teamId);
      if (t && once(`team|${t.id}|${y}`)) {
        const ref: Ref = { kind: "team", id: t.id, label: t.name };
        if (t.foundedYear != null && y < t.foundedYear) add("TEAM_BEFORE_FOUNDED", y, `${t.name} races in ${y} but was formed in ${t.foundedYear}.`, [ref], t.id);
        if (t.closedYear != null && y > t.closedYear) add("TEAM_AFTER_CLOSED", y, `${t.name} races in ${y} but closed in ${t.closedYear}.`, [ref], t.id);
        if (t.ownerships.length && !t.ownerships.some((o) => (o.startYear == null || o.startYear <= y) && (o.endYear == null || o.endYear >= y))) {
          add("TEAM_OWNERSHIP_GAP", y, `${t.name} races in ${y} but no recorded ownership covers that season.`, [ref], t.id);
        }
      }
    }

    if (e.manufacturerId) {
      const m = makes.get(e.manufacturerId);
      if (m) {
        const ref: Ref = { kind: "manufacturer", id: m.id, label: m.name };
        if (m.firstYear == null && m.lastYear == null) {
          if (once(`mk-ne|${m.id}`)) add("MAKE_NOT_ESTABLISHED", null, `${m.name} appears in results, but its participation years are not established.`, [ref], m.id);
        } else if (((m.firstYear != null && y < m.firstYear) || (m.lastYear != null && y > m.lastYear)) && once(`mk|${m.id}|${y}`)) {
          add("MAKE_OUTSIDE_PARTICIPATION", y, `${m.name} appears in ${y}, outside its established participation (${m.firstYear ?? "?"}–${m.lastYear ?? "present"}).`, [ref], m.id);
        }
      }
    }

    if (e.carModelId) {
      const cm = models.get(e.carModelId);
      if (cm) {
        const ref: Ref = { kind: "carModel", id: cm.id, label: cm.name };
        if (e.manufacturerId && cm.manufacturerId !== e.manufacturerId && once(`mw|${cm.id}|${race.id}`)) {
          add("MODEL_WRONG_MAKE", y, `The ${cm.name} is recorded under a different manufacturer in the ${y} ${race.name}.`, [ref, rRef(race)], cm.id, race.id);
        }
        if (((cm.firstYear != null && y < cm.firstYear) || (cm.lastYear != null && y > cm.lastYear)) && once(`mo|${cm.id}|${y}`)) {
          add("MODEL_OUT_OF_RANGE", y, `The ${cm.name} is raced in ${y}, outside its model years (${cm.firstYear ?? "?"}–${cm.lastYear ?? "?"}).`, [ref], cm.id);
        }
      }
    }
  }

  for (const [k, list] of startsByDay) {
    if (list.length < 2) continue;
    const pid = k.split("|")[0]!;
    const y = list[0]!.year;
    add("DRIVER_DOUBLE_BOOKED", y, `${people.get(pid)?.name ?? "A driver"} started ${list.length} races on ${k.split("|")[1]}: ${list.map((r) => r.name).join(", ")}.`, [pRef(pid), ...list.map(rRef)], pid, k.split("|")[1]);
  }

  // ── ownership vs owner's life ──
  for (const t of world.teams) {
    for (const o of t.ownerships) {
      const p = people.get(o.personId);
      const dy = p ? yearOf(p.deathDate) : null;
      if (p && dy != null && o.startYear != null && o.startYear > dy) {
        add("OWNER_AFTER_DEATH", o.startYear, `${p.name}'s ownership of ${t.name} starts in ${o.startYear}, after their death in ${dy}.`, [pRef(p.id), { kind: "team", id: t.id, label: t.name }], t.id, p.id);
      }
    }
  }

  // ── debut established but no start that season (only when that season's results are all published) ──
  const fullyPublished = new Set<number>();
  {
    const byYear = new Map<number, WRace[]>();
    for (const r of world.races) byYear.set(r.year, [...(byYear.get(r.year) ?? []), r]);
    for (const [y, list] of byYear) {
      const live = list.filter((r) => r.status !== "CANCELLED");
      if (live.length && live.every((r) => r.resultsState === "PUBLISHED")) fullyPublished.add(y);
    }
  }
  for (const p of world.people) {
    if (p.debutYear == null || !fullyPublished.has(p.debutYear)) continue;
    if (!startYears.get(p.id)?.has(p.debutYear)) {
      add("DEBUT_NOT_IN_RECORDS", p.debutYear, `${p.name}'s established debut is ${p.debutYear}, but the published ${p.debutYear} results have no start for them.`, [pRef(p.id)], p.id);
    }
  }

  // ── races: tracks, layouts, dates, order, results ──
  const cutoffDay = world.cutoff;
  for (const r of world.races) {
    const y = r.year;
    const t = tracks.get(r.trackId);
    if (t) {
      const ref: Ref = { kind: "track", id: t.id, label: t.name };
      if (t.openedYear != null && y < t.openedYear) add("TRACK_BEFORE_OPEN", y, `The ${y} ${r.name} is at ${t.name}, which opened in ${t.openedYear}.`, [ref, rRef(r)], r.id);
      if (t.closedYear != null && y > t.closedYear) add("TRACK_AFTER_CLOSE", y, `The ${y} ${r.name} is at ${t.name}, which closed in ${t.closedYear}.`, [ref, rRef(r)], r.id);
    }
    if (r.layoutId) {
      const l = layouts.get(r.layoutId);
      if (l && l.trackId !== r.trackId) add("LAYOUT_WRONG_TRACK", y, `The ${y} ${r.name} uses the "${l.name}" layout, which belongs to another track.`, [rRef(r)], r.id);
      else if (l && ((l.validFrom != null && y < l.validFrom) || (l.validTo != null && y > l.validTo))) {
        add("LAYOUT_OUT_OF_RANGE", y, `The ${y} ${r.name} uses the "${l.name}" configuration, in use ${l.validFrom ?? "?"}–${l.validTo ?? "present"}.`, [rRef(r)], r.id);
      }
    }
    if (r.date && r.datePrecision !== "UNKNOWN") {
      if (r.date.getUTCFullYear() !== y) add("RACE_DATE_WRONG_YEAR", y, `The ${y} ${r.name} is dated ${r.date.toISOString().slice(0, 10)}, outside its season.`, [rRef(r)], r.id);
      if (r.date > cutoffDay) add("RACE_AFTER_CUTOFF", y, `The ${y} ${r.name} is dated after the archive's current date.`, [rRef(r)], r.id);
    } else {
      add("RACE_NO_DATE", y, `The ${y} ${r.name} has no date.`, [rRef(r)], r.id);
    }
    if (r.status === "COMPLETED" && r.resultsState === "NOT_ENTERED") add("RESULTS_NOT_ENTERED", y, `The ${y} ${r.name} is marked completed but has no results.`, [rRef(r)], r.id);
    if (r.resultsState === "DRAFT") add("RESULTS_UNPUBLISHED", y, `The ${y} ${r.name} has draft results that are not published.`, [rRef(r)], r.id);
    if (r.resultsState === "PUBLISHED" && !r.hasQualifying) add("QUALIFYING_MISSING", y, `The ${y} ${r.name} has no qualifying positions or pole recorded.`, [rRef(r)], r.id);
  }
  {
    const byYear = new Map<number, WRace[]>();
    for (const r of world.races) if (r.date && r.datePrecision === "DAY") byYear.set(r.year, [...(byYear.get(r.year) ?? []), r]);
    for (const [y, list] of byYear) {
      const bySeq = [...list].sort((a, b) => a.sequence - b.sequence);
      for (let i = 1; i < bySeq.length; i++) {
        const a = bySeq[i - 1]!;
        const b = bySeq[i]!;
        if (b.date! < a.date!) {
          add("RACE_ORDER", y, `In ${y}, race #${b.sequence} (${b.name}) is dated before race #${a.sequence} (${a.name}).`, [rRef(a), rRef(b)], a.id, b.id);
        }
      }
    }
  }

  // ── seasons: points systems, race counts, canon review ──
  const seasons = [...world.seasons].sort((a, b) => a.year - b.year);
  const plans = new Map(world.plans.map((p) => [p.year, p]));
  const psName = (id: string | null) => (id ? (world.pointsSystemNames.get(id) ?? "Unknown system") : "none");
  for (let i = 0; i < seasons.length; i++) {
    const s = seasons[i]!;
    const sRef: Ref = { kind: "season", id: s.id, label: `${s.year} season` };
    const sRaces = world.races.filter((r) => r.year === s.year);
    const plan = plans.get(s.year);
    if (sRaces.length && !s.driverPointsSystemId) add("NO_POINTS_SYSTEM", s.year, `The ${s.year} season has races but no driver points system.`, [sRef], s.id);
    if (plan?.pointsSystemId && s.driverPointsSystemId && plan.pointsSystemId !== s.driverPointsSystemId) {
      add("POINTS_SYSTEM_DIFFERS_FROM_PLAN", s.year, `The ${s.year} season uses ${psName(s.driverPointsSystemId)}; the plan calls for ${psName(plan.pointsSystemId)}.`, [sRef], s.id);
    }
    const prev = seasons[i - 1];
    if (prev && prev.year === s.year - 1 && prev.driverPointsSystemId && s.driverPointsSystemId && prev.driverPointsSystemId !== s.driverPointsSystemId) {
      add("POINTS_SYSTEM_CHANGE", s.year, `Points system changes in ${s.year}: ${psName(prev.driverPointsSystemId)} → ${psName(s.driverPointsSystemId)}.`, [sRef], s.id);
    }
    const expected = plan?.plannedRaceCount ?? s.scheduledRaceCount;
    const pointsRaces = sRaces.filter((r) => r.countsForPoints && r.status !== "CANCELLED").length;
    if (expected != null && sRaces.length && pointsRaces !== expected) {
      add("RACE_COUNT_MISMATCH", s.year, `The ${s.year} season has ${plural(pointsRaces, "points race")}; ${plan?.plannedRaceCount != null ? "the plan" : "the season record"} expects ${expected}.`, [sRef], s.id);
    }
    if (s.canonStatus === "UNREVIEWED" && sRaces.length) add("UNREVIEWED_CANON", s.year, `The ${s.year} season's canon classification has not been reviewed.`, [sRef], s.id);
  }

  // ── plans vs people and calculated standings ──
  for (const plan of world.plans) {
    const y = plan.year;
    const planRef: Ref = { kind: "plan", id: plan.id, label: `${y} season plan` };
    const finals = new Map(world.finals.filter((f) => f.year === y && (f.championship ?? "DRIVER") === "DRIVER").map((f) => [f.position, f.driverId]));
    const hasResults = world.races.some((r) => r.year === y && r.resultsState === "PUBLISHED");
    for (const st of plan.standings) {
      const p = people.get(st.personId);
      if (!p) continue;
      const by = yearOf(p.birthDate);
      const dy = yearOf(p.deathDate);
      const why =
        by != null && y <= by ? `was born in ${by}` : dy != null && y > dy ? `died in ${dy}` : p.debutYear != null && y < p.debutYear ? `debuts in ${p.debutYear}` : null;
      if (why) add("PLANNED_DRIVER_INELIGIBLE", y, `The ${y} plan places ${p.name} ${ordinal(st.position)}, but ${p.name} ${why}.`, [planRef, pRef(p.id)], p.id);
      if (st.position === 1 && hasResults && plan.status === "APPROVED" && fullyPublished.has(y) && !startYears.get(p.id)?.has(y)) {
        add("PLANNED_CHAMPION_NO_STARTS", y, `${p.name} is the approved ${y} champion but has no starts in the published ${y} results.`, [planRef, pRef(p.id)], p.id);
      }
      if (plan.status !== "APPROVED" || !finals.size) continue;
      const calc = finals.get(st.position);
      if (calc === st.personId) continue;
      const code: RuleCode = st.position === 1 ? "CHAMPION_MISMATCH" : st.position === 2 ? "RUNNER_UP_MISMATCH" : "PLANNED_POSITION_MISMATCH";
      const calcName = calc ? (people.get(calc)?.name ?? "another driver") : "nobody";
      add(code, y, `Approved canon places ${p.name} ${ordinal(st.position)} in ${y}; the calculated standings have ${calcName}.`, [planRef, pRef(p.id), ...(calc ? [pRef(calc)] : [])], st.position, p.id, calc);
    }
  }

  // ── a title cannot be shared (scoring decision S1) ──
  for (const championship of ["DRIVER", "OWNER"] as const) {
    const byYear = new Map<number, WFinal[]>();
    for (const f of world.finals) if ((f.championship ?? "DRIVER") === championship && f.position === 1) byYear.set(f.year, [...(byYear.get(f.year) ?? []), f]);
    for (const [y, tied] of byYear) {
      if (tied.length < 2) continue;
      const refs: Ref[] =
        championship === "DRIVER"
          ? tied.flatMap((f) => (f.driverId ? [pRef(f.driverId)] : []))
          : tied.flatMap((f) => (f.teamId ? [{ kind: "team" as const, id: f.teamId, label: `${teams.get(f.teamId)?.name ?? "Team"} #${f.carNumber ?? "?"}` }] : []));
      const names = refs.map((r) => r.label).join(" and ");
      add(
        "TITLE_TIED",
        y,
        `The ${y} ${championship === "DRIVER" ? "driver" : "owner"} championship is tied between ${names} after every tiebreaker. The title cannot be shared: the administrator must rule before the season is approved.`,
        refs,
        championship,
        ...refs.map((r) => r.id),
      );
    }
  }

  // ── divergence decisions still proposed ──
  for (const d of world.divergences) {
    if (d.decision !== "PROPOSED") continue;
    const years = new Set([...(d.year != null ? [d.year] : []), ...d.affectedYears]);
    for (const y of years) add("PROPOSED_DIVERGENCE", y, `"${d.title}" is still a proposal but affects ${y}. Approve or reject it.`, [{ kind: "divergence", id: d.id, label: d.title }], d.id);
  }

  // ── published texts awaiting review ──
  for (const c of world.content) {
    if (c.needsReview) add("CONTENT_NEEDS_REVIEW", c.year, `"${c.title}" was published against facts that have since changed.`, [{ kind: "content", id: c.id, label: c.title }], c.id);
  }

  // ── alternate-history records need a documented reason to exist ──
  const canonRecords: [WPerson | WTeam | WTrack | WMake, RefKind, string][] = [
    ...world.people.map((x) => [x, "person", x.name] as [WPerson, RefKind, string]),
    ...world.teams.map((x) => [x, "team", x.name] as [WTeam, RefKind, string]),
    ...world.makes.map((x) => [x, "manufacturer", x.name] as [WMake, RefKind, string]),
    ...world.tracks.map((x) => [x, "track", x.name] as [WTrack, RefKind, string]),
  ];
  for (const [r, kind, name] of canonRecords) {
    if (r.explained) continue;
    if (r.canonStatus === "INVENTED") {
      add("INVENTED_UNEXPLAINED", null, `${name} is marked as having no real-world counterpart, but no approved decision explains why it exists. Link one, or correct the classification.`, [{ kind, id: r.id, label: name }], r.id);
    } else if (r.canonStatus === "ALTERED") {
      add("ALTERED_UNEXPLAINED", null, `${name} is marked as differing from real history, but no approved decision records how or why.`, [{ kind, id: r.id, label: name }], r.id);
    }
  }

  // ── storylines carry canon from one season to the next ──
  /** The last completed season (the universe's current year is still to come). */
  const lastYear = world.cutoff.getUTCFullYear() - 1;
  const planByYear = new Map(world.plans.map((p) => [p.year, p]));
  for (const st of world.storylines ?? []) {
    if (st.decision === "REJECTED") continue;
    const sRef: Ref = { kind: "storyline", id: st.id, label: st.title };
    const through = Math.min(st.endYear ?? lastYear, lastYear);
    if (st.decision === "PROPOSED") {
      for (let y = st.startYear; y <= through; y++) {
        if (st.beatYears.includes(y) || planByYear.get(y)?.storylineIds?.includes(st.id)) {
          add("PROPOSED_STORYLINE", y, `"${st.title}" is still a proposal but is used in ${y}. Approve or reject it.`, [sRef], st.id);
        }
      }
      continue;
    }
    // Approved and still running after its latest beat: the next season with a plan should say what happens to it.
    const last = Math.max(st.startYear, ...st.beatYears);
    const next = last + 1;
    if ((st.endYear == null || st.endYear > last) && next <= lastYear) {
      const nextPlan = planByYear.get(next);
      if (nextPlan && !nextPlan.storylineIds?.includes(st.id)) {
        add("STORYLINE_NOT_CARRIED", next, `"${st.title}" is still open after ${last}, but the ${next} plan does not address it. Continue it, record a beat, or close it.`, [sRef, { kind: "plan", id: nextPlan.id, label: `${next} season plan` }], st.id);
      }
    }
  }

  // ── scope and exceptions ──
  const from = opts.yearFrom ?? null;
  const to = opts.yearTo ?? null;
  const findings = out
    .filter((f) => f.year == null || ((from == null || f.year >= from) && (to == null || f.year <= to)))
    .map((f) => (opts.exceptions?.has(f.key) ? { ...f, excepted: true } : f));
  const LEVEL_ORDER: Record<Level, number> = { error: 0, warning: 1, info: 2 };
  findings.sort((a, b) => (a.year ?? 0) - (b.year ?? 0) || LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || a.code.localeCompare(b.code) || a.key.localeCompare(b.key));
  return { findings, counts: countFindings(findings) };
}

export function countFindings(findings: readonly Finding[]) {
  const live = findings.filter((f) => !f.excepted);
  return {
    errors: live.filter((f) => f.level === "error").length,
    warnings: live.filter((f) => f.level === "warning").length,
    infos: live.filter((f) => f.level === "info").length,
    excepted: findings.length - live.length,
  };
}

export function ordinal(n: number) {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${s}`;
}
