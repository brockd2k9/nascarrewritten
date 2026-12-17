import { parsePartialDate } from "@/lib/validation/partial-date";
import { slugify } from "@/lib/slug";
import { raceSchema, type BEntry, type BPerson, type BPoints, type BRace, type BSeason, type BTeam, type BTrack, type Bundle, type ImportIssue, type Origin } from "./bundle";
import { layoutValidIn, matchLayout, matchMake, matchModel, matchPerson, matchTeam, matchTrack, pinned, scoreName, type Candidate, type MatchResult } from "./match";
import { fullKey, MAKE_ALIASES, norm, parsePersonName, similarity, tokenOverlap } from "./names";
import { origins } from "./registry";
import type { WRace, World } from "./world";

/**
 * The planner: everything that can be decided without writing. It groups
 * rows into races, collects every reference to a person, team, track,
 * configuration, make and model, matches each against the archive, applies
 * the administrator's decisions and runs the checks that need no database.
 * The dry run (apply.ts) then executes the plan in a transaction that is
 * always rolled back.
 */

export type RefKind = "person" | "team" | "track" | "layout" | "make" | "model";

export type RefDecision =
  | { action: "existing"; id: string }
  | { action: "create" }
  /** People only: keep the name as written on the entry, linked to nobody. */
  | { action: "name-only" }
  | { action: "same-as"; key: string };

export interface Decisions {
  refs: Record<string, RefDecision>;
  races: Record<string, "skip" | "update">;
}
export const emptyDecisions = (): Decisions => ({ refs: {}, races: {} });

export interface ImportOptions {
  /** Publish validated results (they count in statistics) or leave them as drafts. */
  results: "publish" | "draft";
  /** Publish imported recaps, summaries and biographies, or save them as drafts for review. */
  content: "publish" | "draft";
  /** Canon status for created records that do not state one. */
  defaultCanon: "UNREVIEWED" | "HISTORICAL" | "ALTERED" | "INVENTED";
  /** Rows that could not be read are left out (counted as rejected) instead of blocking the import. */
  skipRejectedRows: boolean;
}
export const DEFAULT_OPTIONS: ImportOptions = { results: "publish", content: "draft", defaultCanon: "UNREVIEWED", skipRejectedRows: false };

export interface Ref {
  key: string;
  kind: RefKind;
  written: string;
  /** Key of the track (for a layout) or make (for a model). */
  parentKey: string | null;
  match: MatchResult;
  occurrences: number;
  years: number[];
  roles: string[];
  /** Declared in an entity file/section (drivers, teams, tracks…), not just mentioned. */
  declared: boolean;
  /** Only mentioned by content, divergence notes or adjustments. */
  indirect: boolean;
  /** Other new references in this same import that may be the same entity. */
  incomingDuplicates: Candidate[];
  /** What the system would do without being told. Null = a decision is required. */
  suggested: RefDecision | null;
  decision: RefDecision | null;
  /** decision ?? suggested. */
  resolution: RefDecision | null;
  notes: string[];
}

export interface PlanSeason {
  year: number;
  existingId: string | null;
  locked: boolean;
  def: BSeason | null;
  driverPointsSystem: string | null;
  ownerPointsSystem: string | null;
}

export interface PlanPoints {
  name: string;
  existingId: string | null;
  def: BPoints;
}

export type RacePart = "fields" | "entries" | "qualifying" | "cautions" | "redFlags" | "delays" | "leaders" | "fastest" | "pole" | "dataStatus" | "recap";

export interface PlanRace {
  key: string;
  season: number;
  label: string;
  race: BRace;
  existing: WRace | null;
  /** Only adds details (cautions, weather…) to a race; does not define it. */
  stubOnly: boolean;
  parts: RacePart[];
  /** Race fields the source actually gives (non-null). */
  givenFields: string[];
  decision: "skip" | "update" | null;
  locked: boolean;
  origin: Origin | null;
}

export interface Plan {
  refs: Ref[];
  seasons: PlanSeason[];
  pointsSystems: PlanPoints[];
  races: PlanRace[];
  people: Map<string, BPerson>;
  teams: Map<string, BTeam>;
  tracks: Map<string, BTrack>;
  issues: ImportIssue[];
  /** References that still need an administrator's decision. */
  unresolved: number;
  /** Existing races that differ from the import and need skip/update. Filled by the dry run. */
}

// ───────────── reference keys ─────────────

const PERSON_PIN = (w: string) => pinned(w);
export function personRefKey(written: string): string {
  const p = PERSON_PIN(written);
  if (p) return `person:${p.by}:${p.value}`;
  return `person:${fullKey(parsePersonName(written))}`;
}
export const teamRefKey = (w: string) => (pinned(w) ? `team:${w.trim()}` : `team:${norm(w)}`);
export const trackRefKey = (w: string) => (pinned(w) ? `track:${w.trim()}` : `track:${norm(w)}`);
export const makeRefKey = (w: string) => {
  if (pinned(w)) return `make:${w.trim()}`;
  const n = norm(w);
  return `make:${MAKE_ALIASES[n] ?? n}`;
};
export const modelRefKey = (make: string, model: string) => `model:${makeRefKey(make)}|${norm(model)}`;
export const layoutRefKey = (track: string, layout: string | null, year: number) => `layout:${trackRefKey(track)}|${norm(layout ?? "")}|${layout ? "" : year}`;

/** "Richard Petty #43" (fastest-lap files) → name and car. */
export function splitCar(written: string): { name: string; car: string | null } {
  const m = /^(.*?)\s+#(\S+)$/.exec(written.trim());
  return m ? { name: m[1]!, car: m[2]! } : { name: written.trim(), car: null };
}

export function yearOf(partial: string | null): number | null {
  if (!partial) return null;
  const m = /^(\d{4})/.exec(partial);
  return m ? Number(m[1]) : null;
}

export function personWritten(p: BPerson): string {
  return p.name ?? [p.firstName, p.middleName, p.lastName, p.suffix].filter(Boolean).join(" ");
}

// ───────────── the planner ─────────────

interface Mention {
  kind: RefKind;
  written: string;
  key: string;
  parentKey?: string | null;
  year?: number | null;
  role?: string;
  declared?: boolean;
  indirect?: boolean;
  birthYear?: number | null;
  city?: string | null;
  layout?: { trackWritten: string; name: string | null; year: number };
  model?: { make: string; name: string };
}

const raceLabel = (r: { season: number | null; name: string | null; round: number | null; ref: string | null }) =>
  `${r.season} ${r.name ?? (r.round ? `Round ${r.round}` : r.ref ?? "race")}`;

const SCALAR_SKIP = new Set(["season", "ref", "entries", "qualifying", "cautionList", "redFlags", "weatherDelays", "lapLeaders", "dataStatus"]);

export function raceRefMatches(ref: string, r: { round: number | null; name: string | null; date: string | null; slug?: string | null; ref?: string | null }): boolean {
  const t = ref.trim();
  if (/^\d+$/.test(t)) return r.round === Number(t);
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return r.date === t;
  const n = norm(t);
  return (!!r.name && norm(r.name) === n) || (!!r.slug && r.slug === slugify(t)) || (!!r.ref && norm(r.ref) === n) || (!!r.name && slugify(r.name) === slugify(t));
}

export function buildPlan(bundle: Bundle, world: World, decisions: Decisions, options: ImportOptions = DEFAULT_OPTIONS): Plan {
  const issues: ImportIssue[] = [];
  const err = (code: string, message: string, origin?: Origin | null, subject?: string) => issues.push({ level: "error", code, message, origin: origin ?? undefined, subject });
  const warn = (code: string, message: string, origin?: Origin | null, subject?: string) => issues.push({ level: "warning", code, message, origin: origin ?? undefined, subject });
  const info = (code: string, message: string, origin?: Origin | null, subject?: string) => issues.push({ level: "info", code, message, origin: origin ?? undefined, subject });
  const at = (o: object) => origins.get(o) ?? null;
  void options;

  // ── points systems ──
  const pointsSystems: PlanPoints[] = [];
  for (const p of bundle.pointsSystems) {
    if (!p.name) {
      err("REQUIRED", "A points system needs a name.", at(p));
      continue;
    }
    if (pointsSystems.some((x) => norm(x.name) === norm(p.name!))) {
      err("DUPLICATE_POINTS_SYSTEM", `The points system "${p.name}" is defined twice.`, at(p));
      continue;
    }
    const existing = world.pointsSystems.find((x) => norm(x.name) === norm(p.name!) || x.slug === slugify(p.name!));
    if (existing) info("POINTS_SYSTEM_EXISTS", `The points system "${p.name}" already exists; the existing rules are used and the imported rules are ignored.`, at(p));
    pointsSystems.push({ name: p.name, existingId: existing?.id ?? null, def: p });
  }
  const pointsKnown = (name: string) => pointsSystems.some((x) => norm(x.name) === norm(name)) || world.pointsSystems.some((x) => norm(x.name) === norm(name) || x.slug === slugify(name) || x.slug === name);

  // ── seasons ──
  const seasons = new Map<number, PlanSeason>();
  const seasonFor = (year: number) => {
    let s = seasons.get(year);
    if (!s) {
      const ex = world.seasons.find((x) => x.year === year);
      s = { year, existingId: ex?.id ?? null, locked: ex?.isLocked ?? false, def: null, driverPointsSystem: null, ownerPointsSystem: null };
      seasons.set(year, s);
    }
    return s;
  };
  for (const sd of bundle.seasons) {
    if (sd.year === null) {
      err("REQUIRED", "A season needs a year.", at(sd));
      continue;
    }
    const s = seasonFor(sd.year);
    if (s.def) {
      err("DUPLICATE_SEASON", `The ${sd.year} season is defined twice.`, at(sd));
      continue;
    }
    s.def = sd;
    s.driverPointsSystem = sd.driverPointsSystem;
    s.ownerPointsSystem = sd.ownerPointsSystem;
    for (const n of [sd.driverPointsSystem, sd.ownerPointsSystem]) if (n && !pointsKnown(n)) err("UNKNOWN_POINTS_SYSTEM", `The ${sd.year} season names the points system "${n}", which is neither in the archive nor in this import.`, at(sd));
    if (sd.year > world.currentYear) warn("FUTURE_SEASON", `The ${sd.year} season is after the universe's current date (${world.currentYear}).`, at(sd));
  }

  // ── races: definitions first, then rows that only add details ──
  const races: PlanRace[] = [];
  const defs = bundle.races.filter((r) => r.name || r.track);
  const stubs = bundle.races.filter((r) => !(r.name || r.track));
  for (const r of defs) {
    if (r.season === null) {
      err("REQUIRED", `Race "${r.name ?? r.ref}" has no season.`, at(r));
      continue;
    }
    const s = seasonFor(r.season);
    const key = `${r.season}|${r.round ?? norm(r.name ?? r.ref ?? "")}`;
    if (races.some((x) => x.key === key)) {
      err("DUPLICATE_RACE", `${raceLabel(r)} appears twice in this import.`, at(r), key);
      continue;
    }
    const dup = races.find((x) => x.season === r.season && x.race.name && r.name && norm(x.race.name) === norm(r.name) && x.race.date === r.date);
    if (dup) {
      err("DUPLICATE_RACE", `${raceLabel(r)} on ${r.date ?? "an unknown date"} appears twice in this import (rounds ${dup.race.round ?? "?"} and ${r.round ?? "?"}).`, at(r), key);
      continue;
    }
    races.push({ key, season: r.season, label: raceLabel(r), race: r, existing: null, stubOnly: false, parts: ["fields"], givenFields: [], decision: null, locked: s.locked, origin: at(r) });
  }
  const worldRacesOf = (year: number) => world.races.filter((x) => x.year === year);
  // Existing race for each definition: same round, else same name/slug, else same date and track name.
  for (const pr of races) {
    const r = pr.race;
    const pool = worldRacesOf(pr.season);
    const byRound = r.round !== null ? pool.find((x) => x.round === r.round) : undefined;
    const byName = r.name ? pool.find((x) => norm(x.name) === norm(r.name!) || x.slug === slugify(r.name!)) : undefined;
    const byDate = r.date ? pool.filter((x) => x.date === r.date) : [];
    pr.existing = byRound ?? byName ?? (byDate.length === 1 ? byDate[0]! : null);
    if (byRound && byName && byRound.id !== byName.id) warn("RACE_IDENTITY", `${pr.label}: round ${r.round} is "${byRound.name}" in the archive, but a race named "${byName.name}" also exists (round ${byName.round ?? "—"}). The import is compared with round ${r.round}.`, pr.origin, pr.key);
  }
  const claimed = new Map<string, PlanRace>();
  for (const pr of races) {
    if (!pr.existing) continue;
    const other = claimed.get(pr.existing.id);
    if (other) err("DUPLICATE_RACE", `${pr.label} and ${other.label} both correspond to the archived race "${pr.existing.name}".`, pr.origin, pr.key);
    else claimed.set(pr.existing.id, pr);
  }
  for (const st of stubs) {
    const origin = at(st);
    if (st.season === null || !st.ref) {
      err("REQUIRED", "A row names no season or race.", origin);
      continue;
    }
    const ref = st.ref;
    const inImport = races.filter((x) => x.season === st.season && !x.stubOnly && (raceRefMatches(ref, { ...x.race, slug: null }) || x.key === `${st.season}|${norm(ref)}`));
    let target: PlanRace | undefined;
    if (inImport.length > 1) {
      err("AMBIGUOUS_RACE", `"${ref}" matches more than one race of ${st.season} in this import. Use the round number.`, origin);
      continue;
    }
    if (inImport.length === 1) target = inImport[0];
    else {
      const inDb = worldRacesOf(st.season).filter((x) => raceRefMatches(ref, x));
      if (inDb.length > 1) {
        err("AMBIGUOUS_RACE", `"${ref}" matches more than one archived race of ${st.season}. Use the round number.`, origin);
        continue;
      }
      if (inDb.length === 0) {
        err("UNKNOWN_RACE", `No race "${ref}" in ${st.season} exists in the archive or in this import.`, origin);
        continue;
      }
      const ex = inDb[0]!;
      target = races.find((x) => x.existing?.id === ex.id);
      if (!target) {
        target = {
          key: `${st.season}|${ex.round ?? ex.slug}`,
          season: st.season,
          label: `${st.season} ${ex.name}`,
          race: raceSchema.parse({ season: st.season, ref }),
          existing: ex,
          stubOnly: true,
          parts: [],
          givenFields: [],
          decision: null,
          locked: seasonFor(st.season).locked,
          origin,
        };
        races.push(target);
      }
    }
    mergeStub(target!, st, origin, err);
  }

  // Parts and given fields, decisions, race-level checks.
  for (const pr of races) {
    const r = pr.race;
    const given = Object.entries(r)
      .filter(([k, v]) => !SCALAR_SKIP.has(k) && v !== null && !(k === "recap" || k === "recapTitle"))
      .map(([k]) => k);
    pr.givenFields = given;
    const parts = new Set<RacePart>(pr.parts);
    if (!pr.stubOnly) parts.add("fields");
    else if (given.some((k) => !k.startsWith("fastestLap") && k !== "pole")) parts.add("fields");
    if (r.entries.length) parts.add("entries");
    if (r.qualifying.length) parts.add("qualifying");
    if (r.cautionList.length) parts.add("cautions");
    if (r.redFlags.length) parts.add("redFlags");
    if (r.weatherDelays.length) parts.add("delays");
    if (r.lapLeaders.length) parts.add("leaders");
    if (r.fastestLapDriver) parts.add("fastest");
    if (r.pole) parts.add("pole");
    if (Object.keys(r.dataStatus).length) parts.add("dataStatus");
    if (r.recap) parts.add("recap");
    pr.parts = [...parts];
    const d = decisions.races[pr.key];
    pr.decision = pr.existing ? (d ?? null) : null;
    checkRace(pr, world, { err, warn, info });
  }

  // ── entity references ──
  const mentions: Mention[] = [];
  const people = new Map<string, BPerson>();
  for (const p of bundle.people) {
    const w = personWritten(p);
    if (!w.trim()) {
      err("REQUIRED", "A person needs a name.", at(p));
      continue;
    }
    const key = personRefKey(w);
    if (people.has(key)) {
      warn("DUPLICATE_PERSON_ROW", `${w} is listed more than once; the first row is used.`, at(p));
      continue;
    }
    people.set(key, p);
    const birth = p.birth ? parsePartialDate(p.birth) : null;
    if (typeof birth === "string") err("INVALID_DATE", `${w}: birth date ${birth}`, at(p));
    const death = p.death ? parsePartialDate(p.death) : null;
    if (typeof death === "string") err("INVALID_DATE", `${w}: death date ${death}`, at(p));
    if (yearOf(p.birth) && yearOf(p.death) && yearOf(p.death)! < yearOf(p.birth)!) err("INVALID_DATE", `${w} would have died before being born.`, at(p));
    const roles = p.roles.length ? p.roles : ["DRIVER"];
    for (const role of roles) mentions.push({ kind: "person", written: w, key, role, declared: true, birthYear: yearOf(p.birth) });
    for (const a of p.aliases) if (!a.trim()) warn("BLANK_ALIAS", `${w}: blank alias ignored.`, at(p));
  }
  const teams = new Map<string, BTeam>();
  for (const t of bundle.teams) {
    if (!t.name) {
      err("REQUIRED", "A team needs a name.", at(t));
      continue;
    }
    const key = teamRefKey(t.name);
    if (teams.has(key)) {
      warn("DUPLICATE_TEAM_ROW", `${t.name} is listed more than once; the first row is used.`, at(t));
      continue;
    }
    teams.set(key, t);
    mentions.push({ kind: "team", written: t.name, key, declared: true, year: t.foundedYear });
    if (t.owner) mentions.push({ kind: "person", written: t.owner, key: personRefKey(t.owner), role: "OWNER" });
    if (t.foundedYear && t.closedYear && t.closedYear < t.foundedYear) err("INVALID_YEARS", `${t.name} closed before it was founded.`, at(t));
  }
  const tracks = new Map<string, BTrack>();
  for (const t of bundle.tracks) {
    if (!t.name) {
      err("REQUIRED", "A track needs a name.", at(t));
      continue;
    }
    const key = trackRefKey(t.name);
    if (tracks.has(key)) {
      warn("DUPLICATE_TRACK_ROW", `${t.name} is listed more than once; the first row is used.`, at(t));
      continue;
    }
    tracks.set(key, t);
    mentions.push({ kind: "track", written: t.name, key, declared: true, city: t.city, year: t.openedYear });
    t.layouts.forEach((l, i) => {
      if (l.validFrom && l.validTo && l.validTo < l.validFrom) err("INVALID_YEARS", `${t.name}: configuration ${l.name ?? i + 1} ends before it starts.`, at(t));
    });
  }
  for (const m of bundle.manufacturers) {
    if (!m.name) {
      err("REQUIRED", "A manufacturer needs a name.", at(m));
      continue;
    }
    mentions.push({ kind: "make", written: m.name, key: makeRefKey(m.name), declared: true });
    for (const mo of m.models) if (mo.name) mentions.push({ kind: "model", written: mo.name, key: modelRefKey(m.name, mo.name), parentKey: makeRefKey(m.name), declared: true, model: { make: m.name, name: mo.name } });
  }

  const mentionPerson = (w: string | null, role: string, year: number | null, indirect = false) => {
    if (!w || !w.trim()) return;
    mentions.push({ kind: "person", written: w.trim(), key: personRefKey(w), role, year, indirect });
  };
  for (const pr of races) {
    const r = pr.race;
    const year = pr.season;
    if (r.track) {
      mentions.push({ kind: "track", written: r.track, key: trackRefKey(r.track), year });
      mentions.push({ kind: "layout", written: r.layout ?? "", key: layoutRefKey(r.track, r.layout, year), parentKey: trackRefKey(r.track), year, layout: { trackWritten: r.track, name: r.layout, year } });
    }
    for (const e of [...r.entries, ...r.qualifying]) {
      mentionPerson(e.driver, "DRIVER", year);
      mentionPerson(e.substituteFor, "DRIVER", year);
      mentionPerson(e.crewChief, "CREW_CHIEF", year);
      for (const rel of e.relief) mentionPerson(rel.driver, "DRIVER", year);
      if (e.team) mentions.push({ kind: "team", written: e.team, key: teamRefKey(e.team), year });
      if (e.make) {
        mentions.push({ kind: "make", written: e.make, key: makeRefKey(e.make), year });
        if (e.model) mentions.push({ kind: "model", written: e.model, key: modelRefKey(e.make, e.model), parentKey: makeRefKey(e.make), year, model: { make: e.make, name: e.model } });
      }
    }
    for (const l of r.lapLeaders) mentionPerson(l.driver, "DRIVER", year);
    for (const c of r.cautionList) for (const p of c.involved) mentionPerson(p, "DRIVER", year);
    if (r.pole && norm(r.pole) !== "none") mentionPerson(r.pole, "DRIVER", year);
    if (r.fastestLapDriver) mentionPerson(splitCar(r.fastestLapDriver).name, "DRIVER", year);
  }
  for (const a of bundle.adjustments) {
    mentionPerson(a.driver, "DRIVER", a.season, true);
    if (a.team) mentions.push({ kind: "team", written: a.team, key: teamRefKey(a.team), year: a.season, indirect: true });
  }
  for (const c of bundle.content) {
    if (!c.subject) continue;
    if (c.kind === "BIOGRAPHY") mentionPerson(c.subject, "DRIVER", null, true);
    if (c.kind === "TEAM_HISTORY") mentions.push({ kind: "team", written: c.subject, key: teamRefKey(c.subject), indirect: true });
    if (c.kind === "TRACK_HISTORY") mentions.push({ kind: "track", written: c.subject, key: trackRefKey(c.subject), indirect: true });
    if (c.kind === "MANUFACTURER_HISTORY") mentions.push({ kind: "make", written: c.subject, key: makeRefKey(c.subject), indirect: true });
  }
  for (const d of bundle.divergenceNotes) {
    if (!d.entity) continue;
    if (d.entityType === "Person") mentionPerson(d.entity, "DRIVER", d.year, true);
    if (d.entityType === "Team") mentions.push({ kind: "team", written: d.entity, key: teamRefKey(d.entity), indirect: true });
    if (d.entityType === "Track") mentions.push({ kind: "track", written: d.entity, key: trackRefKey(d.entity), indirect: true });
  }

  // Group mentions into references.
  const refs = new Map<string, Ref & { _birth: number | null; _city: string | null; _m: Mention }>();
  for (const m of mentions) {
    let r = refs.get(m.key);
    if (!r) {
      r = {
        key: m.key,
        kind: m.kind,
        written: m.written,
        parentKey: m.parentKey ?? null,
        match: { status: "new", candidates: [], autoId: null },
        occurrences: 0,
        years: [],
        roles: [],
        declared: false,
        indirect: true,
        incomingDuplicates: [],
        suggested: null,
        decision: null,
        resolution: null,
        notes: [],
        _birth: null,
        _city: null,
        _m: m,
      };
      refs.set(m.key, r);
    }
    r.occurrences++;
    if (m.year && !r.years.includes(m.year)) r.years.push(m.year);
    if (m.role && !r.roles.includes(m.role)) r.roles.push(m.role);
    if (m.declared) {
      r.declared = true;
      r.written = m.written;
    }
    if (!m.indirect) r.indirect = false;
    if (m.birthYear) r._birth = m.birthYear;
    if (m.city) r._city = m.city;
  }
  for (const r of refs.values()) r.years.sort((a, b) => a - b);

  // Match each reference against the archive.
  const firstYear = (r: Ref) => r.years[0] ?? null;
  for (const r of refs.values()) {
    if (r.kind === "person") r.match = matchPerson(r.written, world.people, { birthYear: r._birth });
    else if (r.kind === "team") r.match = matchTeam(r.written, world.teams, firstYear(r));
    else if (r.kind === "track") r.match = matchTrack(r.written, world.tracks, firstYear(r), r._city);
    else if (r.kind === "make") r.match = matchMake(r.written, world.makes);
  }
  // Within-import duplicates among entities that would be created.
  const isNew = (r: Ref) => r.match.status === "new";
  const pool = [...refs.values()].filter((r) => (r.kind === "person" || r.kind === "team" || r.kind === "track") && isNew(r));
  for (let i = 0; i < pool.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = pool[i]!;
      const b = pool[j]!;
      if (a.kind !== b.kind) continue;
      let score = 0;
      let reason = "";
      if (a.kind === "person") {
        const s = Math.max(scoreName(parsePersonName(a.written), parsePersonName(b.written)).score, scoreName(parsePersonName(b.written), parsePersonName(a.written)).score);
        if (s >= 60) {
          score = s;
          reason = "Similar name in this import";
        }
      } else {
        const sim = similarity(norm(a.written), norm(b.written));
        const ov = tokenOverlap(a.written, b.written);
        if (sim >= 0.85 || ov >= 0.75) {
          score = Math.round(Math.max(sim, ov) * 100);
          reason = "Similar name in this import";
        }
      }
      if (score) a.incomingDuplicates.push({ id: b.key, label: b.written, score, reasons: [reason] });
    }
  }

  // Resolve parents before children (tracks → layouts, makes → models).
  const resolveOf = (key: string, depth = 0): RefDecision | null => {
    const r = refs.get(key);
    if (!r || depth > 10) return null;
    const res = r.resolution;
    if (res?.action === "same-as") return resolveOf(res.key, depth + 1);
    return res;
  };
  const decide = (r: Ref) => {
    const d = decisions.refs[r.key] ?? null;
    r.decision = d && validDecision(r, d, world) ? d : null;
    if (d && !r.decision) r.notes.push("The saved decision no longer applies and was ignored.");
    if (r.match.status === "matched") r.suggested = { action: "existing", id: r.match.autoId! };
    else if (r.match.status === "new" && !r.incomingDuplicates.length && !r.indirect) r.suggested = { action: "create" };
    else r.suggested = null;
    r.resolution = r.decision ?? r.suggested;
  };
  for (const r of refs.values()) if (r.kind !== "layout" && r.kind !== "model") decide(r);
  for (const r of refs.values()) {
    if (r.kind === "layout") {
      const m = r._m.layout!;
      const parent = resolveOf(r.parentKey!);
      const bt = tracks.get(r.parentKey!) ?? (parent?.action === "same-as" ? undefined : undefined);
      if (parent?.action === "existing") {
        const t = world.tracks.find((x) => x.id === parent.id);
        r.match = matchLayout(m.name, t?.layouts ?? [], m.year);
        if (!m.name && r.match.status === "new") r.match = { status: "matched", candidates: [], autoId: null, message: r.match.message };
      } else {
        // New track: its configurations come from the import.
        const ls = bt?.layouts ?? [];
        const hit = m.name ? ls.find((l) => l.name && norm(l.name) === norm(m.name!)) : ls.filter((l) => layoutValidIn({ validFrom: l.validFrom, validTo: l.validTo }, m.year)).length === 1 ? ls.find((l) => layoutValidIn({ validFrom: l.validFrom, validTo: l.validTo }, m.year)) : undefined;
        r.match = { status: "new", candidates: [], autoId: null, message: hit ? `Configuration "${hit.name ?? "main"}" of the new track.` : m.name ? `New configuration "${m.name}".` : undefined };
        if (hit && !layoutValidIn({ validFrom: hit.validFrom, validTo: hit.validTo }, m.year)) r.notes.push(`Configuration "${hit.name}" is not in use in ${m.year} (${hit.validFrom ?? "?"}–${hit.validTo ?? ""}).`);
      }
      const d = decisions.refs[r.key] ?? null;
      r.decision = d && validDecision(r, d, world) ? d : null;
      if (r.match.status === "matched") r.suggested = r.match.autoId ? { action: "existing", id: r.match.autoId } : { action: "name-only" };
      else if (r.match.status === "new") r.suggested = m.name || r.match.message ? { action: "create" } : { action: "name-only" };
      else r.suggested = null;
      r.resolution = r.decision ?? r.suggested;
      // "name-only" for a layout means: no configuration recorded.
      if (r.resolution?.action === "existing" && parent?.action === "existing") {
        const t = world.tracks.find((x) => x.id === parent.id);
        const l = t?.layouts.find((x) => x.id === (r.resolution as { id: string }).id);
        if (l && !layoutValidIn(l, m.year)) r.notes.push(`Configuration "${l.name}" is recorded for ${l.validFrom ?? "?"}–${l.validTo ?? ""}, not ${m.year}.`);
      }
    } else if (r.kind === "model") {
      const parent = resolveOf(r.parentKey!);
      if (parent?.action === "existing") {
        const mk = world.makes.find((x) => x.id === parent.id);
        r.match = matchModel(r.written, mk?.models ?? []);
      } else r.match = { status: "new", candidates: [], autoId: null };
      decide(r);
      if (r.resolution?.action === "existing" && parent?.action === "existing") {
        const mk = world.makes.find((x) => x.id === parent.id);
        const mo = mk?.models.find((x) => x.id === (r.resolution as { id: string }).id);
        for (const y of r.years) if (mo && ((mo.firstYear && y < mo.firstYear) || (mo.lastYear && y > mo.lastYear))) r.notes.push(`The ${mo.name} is recorded for ${mo.firstYear ?? "?"}–${mo.lastYear ?? ""}, but appears in ${y}.`);
      }
    }
  }

  // Historical consistency against the chosen records.
  for (const r of refs.values()) {
    const res = resolveOf(r.key);
    if (r.kind === "person") {
      const ex = res?.action === "existing" ? world.people.find((p) => p.id === res.id) : null;
      const def = people.get(r.key);
      const birth = ex?.birthYear ?? yearOf(def?.birth ?? null);
      const death = ex ? null : yearOf(def?.death ?? null);
      for (const y of r.years) {
        if (birth && y < birth) r.notes.push(`Appears in ${y}, before being born (${birth}).`);
        else if (birth && y - birth < 14) r.notes.push(`Would be ${y - birth} years old in ${y}.`);
        else if (birth && y - birth > 75) r.notes.push(`Would be ${y - birth} years old in ${y}.`);
        if (death && y > death) r.notes.push(`Appears in ${y}, after the recorded death (${death}).`);
      }
    }
    if (r.kind === "team" && res?.action === "existing") {
      const t = world.teams.find((x) => x.id === res.id);
      for (const y of r.years) {
        if (t?.fromYear && y < t.fromYear) r.notes.push(`Appears in ${y}, before the team was founded (${t.fromYear}).`);
        if (t?.toYear && y > t.toYear) r.notes.push(`Appears in ${y}, after the team closed (${t.toYear}).`);
      }
    }
    if (r.kind === "track" && res?.action === "existing") {
      const t = world.tracks.find((x) => x.id === res.id);
      for (const y of r.years) {
        if (t?.fromYear && y < t.fromYear) r.notes.push(`Raced on in ${y}, before the track opened (${t.fromYear}).`);
        if (t?.toYear && y > t.toYear) r.notes.push(`Raced on in ${y}, after the track closed (${t.toYear}).`);
      }
    }
  }
  for (const r of refs.values()) for (const n of r.notes) warn("HISTORICAL_INCONSISTENCY", `${kindLabel(r.kind)} "${r.written}": ${n}`, null, r.key);

  // Unresolved references and impossible decisions.
  let unresolved = 0;
  for (const r of refs.values()) {
    if (r.match.status === "invalid" && r.decision === null) {
      err("INVALID_REFERENCE", `${kindLabel(r.kind)} "${r.written}": ${r.match.message}`, null, r.key);
      unresolved++;
      continue;
    }
    if (!r.resolution) unresolved++;
    if (r.resolution?.action === "name-only" && r.kind !== "person" && r.kind !== "layout") err("INVALID_DECISION", `${kindLabel(r.kind)} "${r.written}" must be linked to a record or created.`, null, r.key);
    if (r.resolution?.action === "create" && r.kind === "model") {
      const parent = resolveOf(r.parentKey!);
      if (!parent || parent.action === "name-only") err("INVALID_DECISION", `Model "${r.written}" needs its make resolved first.`, null, r.key);
    }
  }
  if (unresolved) warn("DECISIONS_NEEDED", `${unresolved} reference${unresolved === 1 ? "" : "s"} need${unresolved === 1 ? "s" : ""} your decision before the import can be approved.`);

  // Races that need a track to be created.
  for (const pr of races) {
    if (!pr.existing && !pr.race.track) err("REQUIRED", `${pr.label}: a new race needs a track.`, pr.origin, pr.key);
    if (!pr.existing && !pr.race.name) err("REQUIRED", `${pr.label}: a new race needs a name.`, pr.origin, pr.key);
  }

  // Adjustments and claims.
  for (const a of bundle.adjustments) {
    if (a.season === null || a.delta === null || !a.reason) err("REQUIRED", "A points adjustment needs a season, points and a reason.", at(a));
    if (!a.driver && !a.team) err("REQUIRED", "A points adjustment needs a driver or a team.", at(a));
    if (a.championship === "OWNER" && (!a.team || !a.carNumber)) err("REQUIRED", "An owner-points adjustment needs a team and a car number.", at(a));
  }
  for (const c of bundle.content) {
    if (!c.kind || !c.body) err("REQUIRED", "Content needs a kind and a text.", at(c));
    if (c.kind === "RACE_RECAP" && (!c.season || !c.race)) err("REQUIRED", "A race recap needs a season and a race.", at(c));
    if (c.kind === "SEASON_SUMMARY" && !c.season) err("REQUIRED", "A season summary needs a season.", at(c));
    if (c.kind && !["RACE_RECAP", "SEASON_SUMMARY"].includes(c.kind) && !c.subject) err("REQUIRED", "This content needs a subject (who or what it is about).", at(c));
  }
  for (const d of bundle.divergenceNotes) {
    if (!d.title || !d.alternateOutcome) err("REQUIRED", "A divergence note needs a title and the alternate outcome.", at(d));
    if (d.status === "HISTORICAL") err("INVALID_VALUE", "A divergence note cannot be HISTORICAL: it records a departure from history.", at(d));
  }

  return {
    refs: [...refs.values()].map(({ _birth, _city, _m, ...r }) => {
      void _birth;
      void _city;
      void _m;
      return r;
    }),
    seasons: [...seasons.values()].sort((a, b) => a.year - b.year),
    pointsSystems,
    races: races.sort((a, b) => a.season - b.season || (a.race.round ?? a.race.sequence ?? 999) - (b.race.round ?? b.race.sequence ?? 999)),
    people,
    teams,
    tracks,
    issues,
    unresolved,
  };
}

export const kindLabel = (k: RefKind) => ({ person: "Person", team: "Team", track: "Track", layout: "Configuration", make: "Make", model: "Model" })[k];

function validDecision(r: Ref, d: RefDecision, world: World): boolean {
  if (d.action === "existing") {
    if (r.kind === "person") return world.people.some((p) => p.id === d.id);
    if (r.kind === "team") return world.teams.some((p) => p.id === d.id);
    if (r.kind === "track") return world.tracks.some((p) => p.id === d.id);
    if (r.kind === "make") return world.makes.some((p) => p.id === d.id);
    if (r.kind === "model") return world.makes.some((m) => m.models.some((x) => x.id === d.id));
    if (r.kind === "layout") return world.tracks.some((t) => t.layouts.some((x) => x.id === d.id));
  }
  if (d.action === "name-only") return r.kind === "person" || r.kind === "layout";
  if (d.action === "same-as") return d.key !== r.key && d.key.startsWith(`${r.kind}:`);
  return true;
}

function mergeStub(target: PlanRace, st: BRace, origin: Origin | null, err: (c: string, m: string, o?: Origin | null, s?: string) => void) {
  const r = target.race as Record<string, unknown>;
  for (const [k, v] of Object.entries(st)) {
    if (SCALAR_SKIP.has(k) || v === null) continue;
    if (r[k] === null || r[k] === undefined) r[k] = v;
    else if (r[k] !== v) err("CONFLICTING_VALUES", `${target.label}: ${k} is given as "${r[k]}" and as "${v}".`, origin, target.key);
  }
  target.race.entries.push(...st.entries);
  target.race.qualifying.push(...st.qualifying);
  target.race.cautionList.push(...st.cautionList);
  target.race.redFlags.push(...st.redFlags);
  target.race.weatherDelays.push(...st.weatherDelays);
  target.race.lapLeaders.push(...st.lapLeaders);
  Object.assign(target.race.dataStatus, st.dataStatus);
}

type Report = { err: (c: string, m: string, o?: Origin | null, s?: string) => void; warn: (c: string, m: string, o?: Origin | null, s?: string) => void; info: (c: string, m: string, o?: Origin | null, s?: string) => void };

/** Checks on one race that need no database: dates, positions, laps, cautions, red flags, leaders. */
function checkRace(pr: PlanRace, world: World, { err, warn, info }: Report) {
  const r = pr.race;
  const at = (o: object) => origins.get(o) ?? pr.origin;
  const L = pr.label;
  const k = pr.key;
  if (pr.locked) {
    warn("LOCKED_SEASON", `${L}: the ${pr.season} season is locked. Changes to this race will be refused unless you skip it.`, pr.origin, k);
  }
  if (r.date) {
    const d = parsePartialDate(r.date);
    if (typeof d === "string") err("INVALID_DATE", `${L}: date ${d}`, pr.origin, k);
    else if (d && d.date.getUTCFullYear() !== pr.season) err("INVALID_SEASON_DATE", `${L}: the date ${r.date} is not in the ${pr.season} season.`, pr.origin, k);
    if (d && typeof d !== "string" && r.entries.length && d.date.toISOString().slice(0, 10) > world.currentDate) err("RESULTS_AFTER_UNIVERSE_DATE", `${L}: results are given for a race after the universe's current date (${world.currentDate}).`, pr.origin, k);
  } else if (!pr.existing && !pr.stubOnly) warn("MISSING_INFO", `${L}: no date.`, pr.origin, k);
  if (r.originalDate) {
    const d = parsePartialDate(r.originalDate);
    if (typeof d === "string") err("INVALID_DATE", `${L}: original date ${d}`, pr.origin, k);
  }
  const raceLaps = r.actualLaps ?? r.scheduledLaps ?? pr.existing?.fields.actualLaps ?? pr.existing?.fields.scheduledLaps ?? null;
  const lapsN = typeof raceLaps === "number" ? raceLaps : null;
  if (r.actualLaps !== null && r.scheduledLaps !== null && r.actualLaps > r.scheduledLaps) warn("LAPS_OVER_SCHEDULE", `${L}: ${r.actualLaps} laps were run but ${r.scheduledLaps} were scheduled.`, pr.origin, k);
  if (r.actualLaps !== null && r.actualLaps === 0 && r.entries.length) err("IMPOSSIBLE_LAPS", `${L}: results are given but 0 laps were run.`, pr.origin, k);
  if (r.cautionLaps !== null && lapsN !== null && r.cautionLaps > lapsN) err("CAUTION_LAPS_RACE", `${L}: ${r.cautionLaps} caution laps in a ${lapsN}-lap race.`, pr.origin, k);
  if (r.leaders !== null && r.leadChanges !== null && r.leaders > 1 && r.leadChanges < r.leaders - 1) err("LEAD_CHANGES_LOW", `${L}: ${r.leaders} leaders need at least ${r.leaders - 1} lead changes.`, pr.origin, k);
  if (r.status === "CANCELLED" && r.entries.length) err("CANCELLED_WITH_RESULTS", `${L}: a cancelled race cannot have results.`, pr.origin, k);

  // Entries
  const seen: Record<string, Map<number, BEntry>> = { finish: new Map(), start: new Map(), qualifyingPosition: new Map() };
  const drivers = new Map<string, BEntry>();
  let noFinish = 0;
  let noStart = 0;
  let noLaps = 0;
  for (const e of r.entries) {
    const o = at(e);
    if (!e.driver) {
      err("REQUIRED", `${L}: an entry has no driver.`, o, k);
      continue;
    }
    for (const f of ["finish", "start", "qualifyingPosition"] as const) {
      const v = e[f];
      if (v === null) continue;
      const other = seen[f]!.get(v);
      if (other) err(f === "finish" ? "DUPLICATE_FINISH" : f === "start" ? "DUPLICATE_START" : "DUPLICATE_QUALIFYING", `${L}: ${other.driver} and ${e.driver} share ${f === "finish" ? "finish" : f === "start" ? "start" : "qualifying"} position ${v}.`, o, k);
      else seen[f]!.set(v, e);
    }
    const dk = personRefKey(e.driver);
    const prev = drivers.get(dk);
    if (prev) {
      if ((prev.carNumber ?? "") === (e.carNumber ?? "")) err("DUPLICATE_ENTRY", `${L}: ${e.driver} is entered twice${e.carNumber ? ` in car #${e.carNumber}` : ""}.`, o, k);
      else warn("DUPLICATE_DRIVER", `${L}: ${e.driver} is entered in two cars (#${prev.carNumber ?? "?"} and #${e.carNumber ?? "?"}).`, o, k);
    } else drivers.set(dk, e);
    const nonStarter = e.status === "DID_NOT_QUALIFY" || e.status === "WITHDRAWN" || e.status === "DID_NOT_START";
    if (nonStarter && e.finish !== null) err("NONSTARTER_FINISH", `${L}: ${e.driver} did not start but has finish position ${e.finish}.`, o, k);
    if (!nonStarter && e.finish === null) noFinish++;
    if (!nonStarter && e.start === null) noStart++;
    if (!nonStarter && e.laps === null) noLaps++;
    if (e.laps !== null && lapsN !== null && e.laps > lapsN) err("IMPOSSIBLE_LAPS", `${L}: ${e.driver} completed ${e.laps} laps in a ${lapsN}-lap race.`, o, k);
    if (e.lapsLed !== null && lapsN !== null && e.lapsLed > lapsN) err("IMPOSSIBLE_LAPS_LED", `${L}: ${e.driver} led ${e.lapsLed} laps in a ${lapsN}-lap race.`, o, k);
    if (e.lapsLed !== null && e.laps !== null && e.lapsLed > e.laps) err("IMPOSSIBLE_LAPS_LED", `${L}: ${e.driver} led ${e.lapsLed} laps but completed only ${e.laps}.`, o, k);
    if (e.points !== null && e.points < 0) warn("NEGATIVE_POINTS", `${L}: ${e.driver} has negative points as printed (${e.points}).`, o, k);
    if (e.finish === 1 && e.status && e.status !== "FINISHED" && e.status !== "DISQUALIFIED" && e.status !== "UNKNOWN") warn("WINNER_STATUS", `${L}: the winner's status is ${e.status}.`, o, k);
    for (const rel of e.relief) if (rel.driver && personRefKey(rel.driver) === dk) err("INVALID_RELIEF", `${L}: ${e.driver} cannot relieve himself.`, o, k);
  }
  const starters = r.entries.filter((e) => !["DID_NOT_QUALIFY", "WITHDRAWN", "DID_NOT_START"].includes(e.status ?? ""));
  const finishes = [...seen.finish!.keys()].sort((a, b) => a - b);
  if (finishes.length && finishes[finishes.length - 1]! > starters.length) err("FINISH_BEYOND_FIELD", `${L}: finish position ${finishes[finishes.length - 1]} is larger than the ${starters.length} starters.`, pr.origin, k);
  if (finishes.length && finishes[0] !== 1) err("NO_WINNER", `${L}: nobody finished 1st.`, pr.origin, k);
  const ledTotal = r.entries.reduce((s, e) => s + (e.lapsLed ?? 0), 0);
  if (lapsN !== null && ledTotal > lapsN) err("LAPS_LED_EXCEED", `${L}: laps led add up to ${ledTotal}, more than the ${lapsN} race laps.`, pr.origin, k);
  if (r.entries.length) {
    if (noFinish) warn("MISSING_INFO", `${L}: ${noFinish} starter${noFinish === 1 ? " has" : "s have"} no finish position.`, pr.origin, k);
    if (noStart) info("MISSING_INFO", `${L}: ${noStart} starter${noStart === 1 ? " has" : "s have"} no start position (unknown, not zero).`, pr.origin, k);
    if (noLaps) info("MISSING_INFO", `${L}: laps completed unknown for ${noLaps} starter${noLaps === 1 ? "" : "s"}.`, pr.origin, k);
    if (r.actualLaps === null && r.scheduledLaps === null && !pr.existing) warn("MISSING_INFO", `${L}: the race distance (laps) is unknown, so lap totals cannot be checked.`, pr.origin, k);
  }

  // Qualifying rows must name a driver.
  for (const q of r.qualifying) if (!q.driver) err("REQUIRED", `${L}: a qualifying row has no driver.`, at(q), k);

  // Cautions
  const cNums = new Set<number>();
  let cLaps = 0;
  for (const c of r.cautionList) {
    const o = at(c);
    if (c.number !== null) {
      if (cNums.has(c.number)) err("DUPLICATE_CAUTION", `${L}: caution ${c.number} is listed twice.`, o, k);
      cNums.add(c.number);
    }
    if (c.startLap !== null && c.greenLap !== null && c.greenLap < c.startLap) err("INVALID_CAUTION", `${L}: caution ${c.number ?? ""} goes green (lap ${c.greenLap}) before it starts (lap ${c.startLap}).`, o, k);
    for (const lap of [c.startLap, c.greenLap]) if (lap !== null && lapsN !== null && lap > lapsN) err("INVALID_CAUTION", `${L}: caution ${c.number ?? ""} is on lap ${lap}, beyond the ${lapsN}-lap race.`, o, k);
    const laps = c.laps ?? (c.startLap !== null && c.greenLap !== null ? c.greenLap - c.startLap : null);
    if (laps !== null && c.laps !== null && c.startLap !== null && c.greenLap !== null && c.laps !== c.greenLap - c.startLap) warn("CAUTION_LAPS", `${L}: caution ${c.number ?? ""} says ${c.laps} laps but runs from lap ${c.startLap} to ${c.greenLap}.`, o, k);
    cLaps += laps ?? 0;
  }
  if (r.cautions !== null && r.cautionList.length > r.cautions) err("CAUTION_DETAIL_EXCEEDS", `${L}: ${r.cautionList.length} cautions are listed but the race total is ${r.cautions}.`, pr.origin, k);
  if (r.cautionLaps !== null && cLaps > r.cautionLaps) err("CAUTION_LAPS_EXCEED", `${L}: listed cautions cover ${cLaps} laps but the race total is ${r.cautionLaps}.`, pr.origin, k);
  if (lapsN !== null && cLaps > lapsN) err("CAUTION_LAPS_RACE", `${L}: listed cautions cover ${cLaps} laps in a ${lapsN}-lap race.`, pr.origin, k);

  // Red flags
  const rNums = new Set<number>();
  for (const f of r.redFlags) {
    const o = at(f);
    if (f.number !== null) {
      if (rNums.has(f.number)) err("DUPLICATE_RED_FLAG", `${L}: red flag ${f.number} is listed twice.`, o, k);
      rNums.add(f.number);
    }
    if (f.lap !== null && lapsN !== null && f.lap > lapsN) err("INVALID_RED_FLAG", `${L}: a red flag on lap ${f.lap}, beyond the ${lapsN}-lap race.`, o, k);
    if (f.durationMinutes !== null && f.durationMinutes > 24 * 60) warn("LONG_RED_FLAG", `${L}: a red flag of ${f.durationMinutes} minutes.`, o, k);
  }
  // Weather delays
  for (const d of r.weatherDelays) if (d.lap !== null && lapsN !== null && d.lap > lapsN) err("INVALID_DELAY", `${L}: a weather delay on lap ${d.lap}, beyond the ${lapsN}-lap race.`, at(d), k);
  if (r.weatherDelayCount !== null && r.weatherDelays.length > r.weatherDelayCount) err("DELAY_DETAIL_EXCEEDS", `${L}: ${r.weatherDelays.length} weather delays are listed but the total is ${r.weatherDelayCount}.`, pr.origin, k);
  if (r.weatherDelays.length && r.weatherOutcome && !["DELAYED", "DELAYED_AND_SHORTENED", "OTHER"].includes(r.weatherOutcome)) warn("DELAY_OUTCOME", `${L}: weather delays are listed but the weather outcome is ${r.weatherOutcome}.`, pr.origin, k);

  // Lap leaders
  const segs = r.lapLeaders.filter((l) => l.fromLap !== null && l.toLap !== null).sort((a, b) => a.fromLap! - b.fromLap!);
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]!;
    if (s.toLap! < s.fromLap!) err("INVALID_LEADER", `${L}: ${s.driver} leads from lap ${s.fromLap} to lap ${s.toLap}.`, at(s), k);
    if (i > 0 && s.fromLap! <= segs[i - 1]!.toLap!) err("SEGMENT_OVERLAP", `${L}: lead segments overlap at lap ${s.fromLap}.`, at(s), k);
    if (lapsN !== null && s.toLap! > lapsN) err("INVALID_LEADER", `${L}: ${s.driver} leads to lap ${s.toLap}, beyond the ${lapsN}-lap race.`, at(s), k);
  }
  const leaderTotal = r.lapLeaders.reduce((s, l) => s + (l.lapsLed ?? (l.fromLap !== null && l.toLap !== null ? l.toLap - l.fromLap + 1 : 0)), 0);
  if (lapsN !== null && leaderTotal > lapsN) err("LAPS_LED_EXCEED", `${L}: the lap leaders account for ${leaderTotal} laps in a ${lapsN}-lap race.`, pr.origin, k);
  const byLeader = new Map<string, number>();
  for (const l of r.lapLeaders) if (l.driver) byLeader.set(personRefKey(l.driver), (byLeader.get(personRefKey(l.driver)) ?? 0) + (l.lapsLed ?? (l.fromLap !== null && l.toLap !== null ? l.toLap - l.fromLap + 1 : 0)));
  for (const [dk, laps] of byLeader) {
    const e = r.entries.find((x) => x.driver && personRefKey(x.driver) === dk);
    if (e && e.lapsLed !== null && e.lapsLed !== laps) err("LAPS_LED_MISMATCH", `${L}: the lap leaders give ${e.driver} ${laps} laps led, the results ${e.lapsLed}.`, pr.origin, k);
    if (!e && r.entries.length) err("LEADER_NOT_ENTERED", `${L}: lap leader ${r.lapLeaders.find((x) => x.driver && personRefKey(x.driver) === dk)?.driver} is not in the results.`, pr.origin, k);
  }
  if (r.fastestLapNumber !== null && lapsN !== null && r.fastestLapNumber > lapsN) err("FASTEST_LAP_NUMBER", `${L}: fastest lap on lap ${r.fastestLapNumber} of ${lapsN}.`, pr.origin, k);
  if (r.fastestLapDriver && r.entries.length && !r.entries.some((e) => e.driver && personRefKey(e.driver) === personRefKey(splitCar(r.fastestLapDriver!).name))) err("FASTEST_NOT_ENTERED", `${L}: the fastest-lap driver ${r.fastestLapDriver} is not in the results.`, pr.origin, k);
  if (r.pole && norm(r.pole) !== "none" && r.entries.length && !r.entries.some((e) => e.driver && personRefKey(e.driver) === personRefKey(r.pole!))) err("POLE_NOT_ENTERED", `${L}: the pole winner ${r.pole} is not in the results.`, pr.origin, k);
  for (const c of r.cautionList) for (const p of c.involved) if (r.entries.length && !r.entries.some((e) => e.driver && personRefKey(e.driver) === personRefKey(p))) err("CAUTION_DRIVER_NOT_ENTERED", `${L}: ${p}, involved in a caution, is not in the results.`, at(c), k);
  if (r.recap && !r.recapTitle) info("MISSING_INFO", `${L}: the recap has no title; the race name is used.`, pr.origin, k);
}
