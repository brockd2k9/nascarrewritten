import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/lib/db";
import { displayName } from "@/lib/format";
import { parsePartialDate } from "@/lib/validation/partial-date";
import { TIEBREAKERS } from "@/lib/validation/points";
import { analyzeOneRace } from "@/stats/db";
import { snapshot, translatePrismaError, type ChangeLog, type EntityType } from "@/domain/audit";
import { resolveSlug } from "@/domain/crud";
import { rulesFromForm } from "@/domain/points";
import type { BContent, BEntry, BRace, Bundle, ImportIssue, Origin } from "./bundle";
import { nameParts, norm } from "./names";
import {
  layoutRefKey,
  makeRefKey,
  modelRefKey,
  personRefKey,
  personWritten,
  raceRefMatches,
  splitCar,
  teamRefKey,
  trackRefKey,
  type ImportOptions,
  type Plan,
  type PlanRace,
  type Ref,
} from "./plan";
import { origins } from "./registry";
import type { World } from "./world";

/**
 * Executes a plan inside a transaction. The same code runs for the dry run
 * (whose transaction is always rolled back) and for the approved commit, so
 * the preview shows exactly what the commit will do.
 */

export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
}
export interface ChangeView {
  type: EntityType;
  op: "CREATE" | "UPDATE" | "DELETE";
  id: string;
  label: string;
  group: string | null;
  fields?: FieldChange[];
}
export interface RaceOutcome {
  key: string;
  label: string;
  existingId: string | null;
  /** created | updated | identical | skipped | refused */
  outcome: "created" | "updated" | "identical" | "skipped" | "refused";
  decision: "skip" | "update" | null;
  needsDecision: boolean;
  locked: boolean;
  published: boolean;
  wasPublished: boolean;
  changes: number;
  raceFields: FieldChange[];
  entries: { created: number; updated: number; deleted: number };
  details: ChangeView[];
}
export interface Counts {
  created: number;
  updated: number;
  deleted: number;
  skipped: number;
}
export interface ApplyResult {
  counts: Record<string, Counts>;
  totals: Counts;
  changes: ChangeView[];
  races: RaceOutcome[];
  issues: ImportIssue[];
  /** Entity types touched that feed the statistics engine. */
  affectsStats: boolean;
  /** Existing records updated (needs a reason). */
  updatesExisting: boolean;
  /** Published history changed (needs a reason; affects public pages). */
  changesPublished: boolean;
  seasonsTouched: string[];
}

const STATS_TYPES = new Set<EntityType>(["Race", "RaceEntry", "Caution", "RedFlag", "WeatherDelay", "LeadSegment", "RaceDataStatus", "ReliefDriver", "PointsAdjustment", "Season", "PointsSystem"]);

class Recorder {
  changes: ChangeView[] = [];
  skipped: Record<string, number> = {};
  group: string | null = null;
  constructor(private log: ChangeLog | null) {}
  private add(type: EntityType, op: ChangeView["op"], id: string, label: string, fields?: FieldChange[]) {
    this.changes.push({ type, op, id, label, group: this.group, fields });
  }
  async created(type: EntityType, row: { id: string | number }, label: string) {
    await this.log?.created(type, row);
    this.add(type, "CREATE", String(row.id), label);
  }
  /** Records an update only when something changed. Returns the changed fields. */
  async updated(type: EntityType, before: { id: string | number }, after: { id: string | number }, label: string) {
    const b = snapshot(before) as Record<string, unknown>;
    const a = snapshot(after) as Record<string, unknown>;
    const fields = Object.keys(a)
      .filter((k) => k !== "updatedAt" && JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null))
      .map((k) => ({ field: k, before: b[k] ?? null, after: a[k] ?? null }));
    if (!fields.length) return fields;
    await this.log?.updated(type, before, after);
    this.add(type, "UPDATE", String(after.id), label, fields);
    return fields;
  }
  async deleted(type: EntityType, before: { id: string | number }, label: string) {
    await this.log?.deleted(type, before);
    this.add(type, "DELETE", String(before.id), label);
  }
  skip(type: string, n = 1) {
    this.skipped[type] = (this.skipped[type] ?? 0) + n;
  }
}

const dec = (v: number | null | undefined) => (v === null || v === undefined ? null : new Prisma.Decimal(v));
const same = (a: unknown, b: unknown) => {
  const n = (v: unknown) => (v instanceof Prisma.Decimal ? Number(v) : v instanceof Date ? v.toISOString() : v ?? null);
  return JSON.stringify(n(a)) === JSON.stringify(n(b));
};
function pdate(s: string | null): { date: Date | null; precision: "DAY" | "MONTH" | "YEAR" | "UNKNOWN" } {
  if (!s) return { date: null, precision: "UNKNOWN" };
  const p = parsePartialDate(s);
  if (!p || typeof p === "string") return { date: null, precision: "UNKNOWN" };
  return { date: p.date, precision: p.precision };
}
const NON_STARTER = new Set(["DID_NOT_QUALIFY", "WITHDRAWN", "DID_NOT_START"]);
void NON_STARTER;

/** Entry fields filled with a default when the source is silent; on an update they change only when the source says so. */
const DERIVED_ENTRY: Record<string, true> = { entryOutcome: true, finishStatusText: true, finishStatusCategory: true, pointsEligible: true };
function entryGives(e: BEntry, field: string) {
  if (field === "pointsEligible") return e.pointsEligible !== null;
  if (field === "finishStatusText") return e.reason !== null || e.status !== null;
  return e.status !== null;
}

export interface ApplyContext {
  tx: Tx;
  plan: Plan;
  bundle: Bundle;
  world: World;
  options: ImportOptions;
  actorId: string;
  log: ChangeLog | null;
}

export async function applyPlan(ctx: ApplyContext): Promise<ApplyResult & { claims: Claim[]; resolveRef: (key: string) => Promise<string | null> }> {
  const { tx, plan, bundle, world, options } = ctx;
  const rec = new Recorder(ctx.log);
  const issues: ImportIssue[] = [];
  const err = (code: string, message: string, origin?: Origin | null, subject?: string) => issues.push({ level: "error", code, message, origin: origin ?? undefined, subject });
  const warn = (code: string, message: string, origin?: Origin | null, subject?: string) => issues.push({ level: "warning", code, message, origin: origin ?? undefined, subject });
  const at = (o: object) => origins.get(o) ?? null;
  const canon = (c: string | null) => (c ?? options.defaultCanon) as "UNREVIEWED" | "HISTORICAL" | "ALTERED" | "INVENTED";
  const refs = new Map(plan.refs.map((r) => [r.key, r]));
  const ids = new Map<string, string | null>();
  const labels = new Map<string, string>();
  const seasonsTouched = new Set<string>();
  const claims: Claim[] = [];

  // ── reference resolution (creating records on first use) ──
  const final = (key: string, depth = 0): Ref | null => {
    const r = refs.get(key);
    if (!r || depth > 10) return null;
    return r.resolution?.action === "same-as" ? final(r.resolution.key, depth + 1) : r;
  };
  const creating = new Map<string, Promise<string | null>>();
  async function idFor(key: string | null): Promise<string | null> {
    if (!key) return null;
    const r = final(key);
    if (!r || !r.resolution) return null;
    if (ids.has(r.key)) return ids.get(r.key)!;
    const res = r.resolution;
    if (res.action === "existing") {
      ids.set(r.key, res.id);
      await enrichExisting(r, res.id);
      return res.id;
    }
    if (res.action === "name-only") {
      ids.set(r.key, null);
      return null;
    }
    if (!creating.has(r.key)) creating.set(r.key, createFor(r));
    const id = await creating.get(r.key)!;
    ids.set(r.key, id);
    return id;
  }
  /** Same-as and "existing" decisions that link a new spelling: remember it as an alias. */
  async function aliasesFor(personId: string) {
    const forms = plan.refs.filter((x) => x.kind === "person" && x.decision && final(x.key)?.key && ids.get(final(x.key)!.key) === personId);
    if (!forms.length) return;
    const p = await tx.person.findUnique({ where: { id: personId }, include: { aliases: true } });
    if (!p) return;
    const known = new Set([norm([p.firstName, p.middleName, p.lastName, p.suffix].filter(Boolean).join(" ")), norm([p.firstName, p.lastName].join(" ")), ...p.aliases.map((a) => norm(a.alias))]);
    for (const f of forms) {
      if (f.written.startsWith("id:") || f.written.startsWith("slug:")) continue;
      const w = f.written.trim();
      if (known.has(norm(w)) || known.has(norm(w.split(",").reverse().join(" ")))) continue;
      known.add(norm(w));
      const row = await tx.personAlias.create({ data: { personId, alias: w.slice(0, 120), type: "VARIANT" } });
      await rec.created("PersonAlias", row, `Alias "${w}" for ${displayName(p)}`);
    }
  }

  async function createFor(r: Ref): Promise<string | null> {
    if (r.kind === "person") {
      const def = plan.people.get(r.key);
      const parts = def && (def.firstName || def.lastName) ? { firstName: def.firstName ?? "", middleName: def.middleName, lastName: def.lastName ?? "", suffix: def.suffix, nickname: def.nickname } : nameParts(def ? personWritten(def) : r.written);
      if (!parts.lastName) {
        err("INVALID_NAME", `Cannot create a person from "${r.written}".`, null, r.key);
        return null;
      }
      const name = displayName({ firstName: parts.firstName, lastName: parts.lastName, suffix: parts.suffix, nickname: null });
      const birth = pdate(def?.birth ?? null);
      const death = pdate(def?.death ?? null);
      const roles = [...new Set(r.roles.filter((x) => ["DRIVER", "OWNER", "CREW_CHIEF", "OFFICIAL", "OTHER"].includes(x)))] as ("DRIVER" | "OWNER" | "CREW_CHIEF" | "OFFICIAL" | "OTHER")[];
      const row = await tx.person.create({
        data: {
          slug: await resolveSlug(tx, "person", null, name),
          firstName: parts.firstName,
          middleName: parts.middleName ?? null,
          lastName: parts.lastName,
          suffix: parts.suffix ?? null,
          nickname: def?.nickname ?? parts.nickname ?? null,
          roles: roles.length ? roles : ["DRIVER"],
          birthDate: birth.date,
          birthDatePrecision: birth.precision,
          birthPlace: def?.birthPlace ?? null,
          deathDate: death.date,
          deathDatePrecision: death.precision,
          deathPlace: def?.deathPlace ?? null,
          hometown: def?.hometown ?? null,
          nationality: def?.nationality ?? null,
          notes: def?.notes ?? null,
          isPublic: def?.isPublic ?? true,
          canonStatus: canon(def?.canonStatus ?? null),
        },
      });
      labels.set(row.id, name);
      await rec.created("Person", row, name);
      const seen = new Set<string>();
      for (const a of def?.aliases ?? []) {
        const alias = a.trim();
        if (!alias || seen.has(norm(alias))) continue;
        seen.add(norm(alias));
        const al = await tx.personAlias.create({ data: { personId: row.id, alias: alias.slice(0, 120), type: "VARIANT" } });
        await rec.created("PersonAlias", al, `Alias "${alias}" for ${name}`);
      }
      // Other spellings in this import that were tied to this person.
      if (def?.biography) await upsertContent({ kind: "BIOGRAPHY", season: null, race: null, subject: null, title: `${name}`, body: def.biography }, { personId: row.id }, at(def));
      return row.id;
    }
    if (r.kind === "team") {
      const def = plan.teams.get(r.key);
      const name = def?.name ?? r.written;
      const row = await tx.team.create({
        data: { slug: await resolveSlug(tx, "team", null, name), name, foundedYear: def?.foundedYear ?? null, closedYear: def?.closedYear ?? null, baseLocation: def?.baseLocation ?? null, notes: def?.notes ?? null, canonStatus: canon(def?.canonStatus ?? null) },
      });
      labels.set(row.id, name);
      await rec.created("Team", row, name);
      if (def?.owner) {
        const ownerId = await idFor(personRefKey(def.owner));
        if (ownerId) {
          const o = await tx.teamOwnership.create({ data: { teamId: row.id, personId: ownerId, role: "PRINCIPAL" } });
          await rec.created("TeamOwnership", o, `${def.owner} owns ${name}`);
        } else warn("OWNER_NOT_LINKED", `${name}: owner "${def.owner}" was not linked to a person, so no ownership was recorded.`, at(def));
      }
      if (def?.history) await upsertContent({ kind: "TEAM_HISTORY", season: null, race: null, subject: null, title: name, body: def.history }, { teamId: row.id }, at(def));
      return row.id;
    }
    if (r.kind === "track") {
      const def = plan.tracks.get(r.key);
      const name = def?.name ?? r.written;
      const row = await tx.track.create({
        data: {
          slug: await resolveSlug(tx, "track", null, name),
          name,
          city: def?.city ?? null,
          state: def?.state ?? null,
          ...(def?.country ? { country: def.country } : {}),
          openedYear: def?.openedYear ?? null,
          closedYear: def?.closedYear ?? null,
          notes: def?.notes ?? null,
          canonStatus: canon(def?.canonStatus ?? null),
        },
      });
      labels.set(row.id, name);
      await rec.created("Track", row, name);
      for (const l of def?.layouts ?? []) await createLayout(row.id, name, l);
      if (def?.history) await upsertContent({ kind: "TRACK_HISTORY", season: null, race: null, subject: null, title: name, body: def.history }, { trackId: row.id }, at(def));
      return row.id;
    }
    if (r.kind === "make") {
      const def = bundle.manufacturers.find((m) => m.name && makeRefKey(m.name) === r.key);
      const name = def?.name ?? r.written;
      const row = await tx.manufacturer.create({ data: { slug: await resolveSlug(tx, "manufacturer", null, name), name, country: def?.country ?? null, notes: def?.notes ?? null } });
      labels.set(row.id, name);
      await rec.created("Manufacturer", row, name);
      return row.id;
    }
    if (r.kind === "model") {
      const makeId = await idFor(r.parentKey);
      if (!makeId) return null;
      const def = bundle.manufacturers.flatMap((m) => m.models.map((x) => ({ m, x }))).find(({ m, x }) => m.name && x.name && modelRefKey(m.name, x.name) === r.key)?.x;
      const existing = await tx.carModel.findFirst({ where: { manufacturerId: makeId, name: { equals: r.written, mode: "insensitive" } } });
      if (existing) return existing.id;
      const row = await tx.carModel.create({ data: { manufacturerId: makeId, name: def?.name ?? r.written, firstYear: def?.firstYear ?? null, lastYear: def?.lastYear ?? null } });
      await rec.created("CarModel", row, `${r.written}`);
      return row.id;
    }
    if (r.kind === "layout") {
      const trackId = await idFor(r.parentKey);
      if (!trackId) return null;
      const name = r.written.trim();
      const existing = await tx.trackLayout.findMany({ where: { trackId } });
      // A configuration created with a new track.
      const year = Number(r.key.split("|").pop()) || r.years[0] || null;
      const byName = name ? existing.find((l) => norm(l.name) === norm(name)) : null;
      if (byName) return byName.id;
      if (!name) {
        const valid = existing.filter((l) => (l.validFrom === null || !year || l.validFrom <= year) && (l.validTo === null || !year || l.validTo >= year));
        return valid.length === 1 ? valid[0]!.id : existing.length === 1 ? existing[0]!.id : null;
      }
      return createLayout(trackId, labels.get(trackId) ?? "", { name, lengthMiles: null, surface: null, shape: null, banking: null, validFrom: null, validTo: null });
    }
    return null;
  }

  async function createLayout(trackId: string, trackName: string, l: { name: string | null; lengthMiles: number | null; surface: string | null; shape: string | null; banking: string | null; validFrom: number | null; validTo: number | null }) {
    const row = await tx.trackLayout.create({
      data: {
        trackId,
        name: l.name ?? "Main",
        lengthMiles: dec(l.lengthMiles),
        surface: (l.surface ?? "UNKNOWN") as "UNKNOWN",
        shape: (l.shape ?? "UNKNOWN") as "UNKNOWN",
        banking: l.banking,
        validFrom: l.validFrom,
        validTo: l.validTo,
      },
    });
    await rec.created("TrackLayout", row, `${trackName} — ${row.name}`);
    return row.id;
  }

  /** Declared entities that matched existing records: fill in blanks only, never overwrite. */
  const enriched = new Set<string>();
  async function enrichExisting(r: Ref, id: string) {
    if (enriched.has(id)) return;
    enriched.add(id);
    if (r.kind === "person") {
      const before = await tx.person.findUnique({ where: { id } });
      if (!before) return;
      labels.set(id, displayName(before));
      const def = plan.people.get(r.key);
      const data: Record<string, unknown> = {};
      const roles = new Set(before.roles);
      for (const role of r.roles) if (["DRIVER", "OWNER", "CREW_CHIEF", "OFFICIAL", "OTHER"].includes(role)) roles.add(role as "DRIVER");
      if (roles.size !== before.roles.length) data.roles = [...roles];
      if (def) {
        const fill = (field: keyof typeof before, value: unknown, label: string) => {
          if (value === null || value === undefined || value === "") return;
          const cur = before[field];
          if (cur === null || cur === undefined) data[field] = value;
          else if (!same(cur, value)) warn("KEPT_EXISTING", `${displayName(before)}: ${label} is "${cur instanceof Date ? cur.toISOString().slice(0, 10) : String(cur)}" in the archive and "${value instanceof Date ? value.toISOString().slice(0, 10) : String(value)}" in the import; the archive value was kept.`, at(def), r.key);
        };
        const birth = pdate(def.birth);
        const death = pdate(def.death);
        if (birth.date && (before.birthDate === null || before.birthDatePrecision === "UNKNOWN")) {
          data.birthDate = birth.date;
          data.birthDatePrecision = birth.precision;
        } else fill("birthDate", birth.date, "birth date");
        if (death.date && before.deathDate === null) {
          data.deathDate = death.date;
          data.deathDatePrecision = death.precision;
        } else fill("deathDate", death.date, "death date");
        fill("middleName", def.middleName, "middle name");
        fill("nickname", def.nickname, "nickname");
        fill("birthPlace", def.birthPlace, "birthplace");
        fill("deathPlace", def.deathPlace, "place of death");
        fill("hometown", def.hometown, "hometown");
        fill("nationality", def.nationality, "nationality");
        if (def.canonStatus && before.canonStatus === "UNREVIEWED") data.canonStatus = def.canonStatus;
        for (const a of def.aliases) {
          const alias = a.trim();
          if (!alias) continue;
          const has = await tx.personAlias.findFirst({ where: { personId: id, alias } });
          if (has) continue;
          const al = await tx.personAlias.create({ data: { personId: id, alias: alias.slice(0, 120), type: "VARIANT" } });
          await rec.created("PersonAlias", al, `Alias "${alias}" for ${displayName(before)}`);
        }
        if (def.biography) await upsertContent({ kind: "BIOGRAPHY", season: null, race: null, subject: null, title: displayName(before), body: def.biography }, { personId: id }, at(def));
      }
      if (Object.keys(data).length) {
        const after = await tx.person.update({ where: { id }, data });
        await rec.updated("Person", before, after, displayName(before));
      } else if (def) rec.skip("Person");
      return;
    }
    if (r.kind === "team") {
      const before = await tx.team.findUnique({ where: { id } });
      if (!before) return;
      labels.set(id, before.name);
      const def = plan.teams.get(r.key);
      if (!def) return;
      const data: Record<string, unknown> = {};
      for (const [f, v] of [["foundedYear", def.foundedYear], ["closedYear", def.closedYear], ["baseLocation", def.baseLocation]] as const) {
        if (v === null) continue;
        if (before[f] === null) data[f] = v;
        else if (!same(before[f], v)) warn("KEPT_EXISTING", `${before.name}: ${f} is "${before[f]}" in the archive and "${v}" in the import; the archive value was kept.`, at(def), r.key);
      }
      if (def.canonStatus && before.canonStatus === "UNREVIEWED") data.canonStatus = def.canonStatus;
      if (Object.keys(data).length) {
        const after = await tx.team.update({ where: { id }, data });
        await rec.updated("Team", before, after, before.name);
      } else rec.skip("Team");
      if (def.history) await upsertContent({ kind: "TEAM_HISTORY", season: null, race: null, subject: null, title: before.name, body: def.history }, { teamId: id }, at(def));
      return;
    }
    if (r.kind === "track") {
      const before = await tx.track.findUnique({ where: { id }, include: { layouts: true } });
      if (!before) return;
      labels.set(id, before.name);
      const def = plan.tracks.get(r.key);
      if (!def) return;
      const data: Record<string, unknown> = {};
      for (const [f, v] of [["city", def.city], ["state", def.state], ["openedYear", def.openedYear], ["closedYear", def.closedYear]] as const) {
        if (v === null) continue;
        if (before[f] === null) data[f] = v;
        else if (!same(before[f], v)) warn("KEPT_EXISTING", `${before.name}: ${f} is "${before[f]}" in the archive and "${v}" in the import; the archive value was kept.`, at(def), r.key);
      }
      if (def.canonStatus && before.canonStatus === "UNREVIEWED") data.canonStatus = def.canonStatus;
      const { layouts, ...plain } = before;
      if (Object.keys(data).length) {
        const after = await tx.track.update({ where: { id }, data });
        await rec.updated("Track", plain, after, before.name);
      } else rec.skip("Track");
      for (const l of def.layouts) {
        const hit = layouts.find((x) => norm(x.name) === norm(l.name ?? "Main"));
        if (hit) rec.skip("TrackLayout");
        else await createLayout(id, before.name, l);
      }
      if (def.history) await upsertContent({ kind: "TRACK_HISTORY", season: null, race: null, subject: null, title: before.name, body: def.history }, { trackId: id }, at(def));
    }
    if (r.kind === "make") {
      const m = await tx.manufacturer.findUnique({ where: { id } });
      if (m) labels.set(id, m.name);
    }
  }

  // ── content (recaps, summaries, biographies, histories) ──
  async function upsertContent(c: BContent, target: Partial<Record<"raceId" | "seasonId" | "personId" | "teamId" | "trackId" | "manufacturerId", string>>, origin: Origin | null) {
    if (!c.kind || !c.body) return;
    const kind = c.kind;
    const where = { kind, ...target };
    let doc = await tx.contentDocument.findFirst({ where, include: { revisions: { orderBy: { createdAt: "desc" }, take: 1 } } });
    const publish = options.content === "publish";
    const title = c.title ?? "Untitled";
    if (!doc) {
      const created = await tx.contentDocument.create({ data: { kind, title, ...target } });
      await rec.created("ContentDocument", created, `${kind.replace(/_/g, " ").toLowerCase()}: ${title}`);
      doc = { ...created, revisions: [] };
    } else if (doc.revisions[0] && doc.revisions[0].body.trim() === c.body.trim()) {
      rec.skip("ContentRevision");
      return;
    }
    const rev = await tx.contentRevision.create({
      data: {
        documentId: doc.id,
        body: c.body,
        summary: "Imported",
        origin: "IMPORTED",
        status: publish && !doc.publishedRevisionId ? "PUBLISHED" : "DRAFT",
        authorId: ctx.actorId,
        ...(publish && !doc.publishedRevisionId ? { approvedById: ctx.actorId, approvedAt: new Date() } : {}),
      },
    });
    await rec.created("ContentRevision", rev, `Text for ${title}`);
    if (publish && !doc.publishedRevisionId) {
      const { revisions: _r, ...plain } = doc;
      void _r;
      const after = await tx.contentDocument.update({ where: { id: doc.id }, data: { publishedRevisionId: rev.id } });
      await rec.updated("ContentDocument", plain, after, title);
    } else if (doc.publishedRevisionId) {
      warn("CONTENT_KEPT", `"${title}" already has published text; the imported text was saved as a draft revision for review.`, origin);
    }
  }

  // ── points systems ──
  const pointsIds = new Map<string, string>();
  for (const p of plan.pointsSystems) {
    if (p.existingId) {
      pointsIds.set(norm(p.name), p.existingId);
      rec.skip("PointsSystem");
      continue;
    }
    const d = p.def;
    try {
      const rules = rulesFromForm({
        slug: null,
        name: p.name,
        description: d.description,
        positions: d.positions,
        beyondTable: d.beyondTable === null ? null : Math.round(d.beyondTable),
        distanceBasis: d.distanceBasis ?? "SCHEDULED",
        distanceBands: d.distanceBands ? d.distanceBands.replace(/\s*;\s*/g, "\n") : null,
        perLap: d.perLap === null ? null : String(d.perLap),
        startBonus: d.startBonus === null ? null : Math.round(d.startBonus),
        winBonus: d.winBonus === null ? null : Math.round(d.winBonus),
        ledLapBonus: d.ledLapBonus === null ? null : Math.round(d.ledLapBonus),
        mostLapsLedBonus: d.mostLapsLedBonus === null ? null : Math.round(d.mostLapsLedBonus),
        poleBonus: d.poleBonus === null ? null : Math.round(d.poleBonus),
        qualifyingPositions: d.qualifyingPositions,
        disqualifiedEarnPoints: d.disqualifiedEarnPoints ?? false,
        rounding: d.rounding ?? "NONE",
        zeroFloor: d.zeroFloor ?? "NONE",
        tiebreakers: d.tiebreakers.filter((t): t is (typeof TIEBREAKERS)[number] => (TIEBREAKERS as readonly string[]).includes(t)),
      });
      for (const t of d.tiebreakers) if (!(TIEBREAKERS as readonly string[]).includes(t)) warn("UNKNOWN_TIEBREAKER", `${p.name}: unknown tiebreaker "${t}" ignored.`, at(d));
      const row = await tx.pointsSystem.create({ data: { slug: await resolveSlug(tx, "pointsSystem", null, p.name), name: p.name, description: d.description, kind: "COMPOSITE", rules } });
      await rec.created("PointsSystem", row, p.name);
      pointsIds.set(norm(p.name), row.id);
    } catch (e) {
      err("INVALID_POINTS_SYSTEM", `${p.name}: ${e instanceof Error ? e.message : String(e)}`, at(d));
    }
  }
  const pointsId = (name: string | null) => {
    if (!name) return null;
    return pointsIds.get(norm(name)) ?? world.pointsSystems.find((x) => norm(x.name) === norm(name) || x.slug === name)?.id ?? null;
  };

  // ── seasons ──
  const seasonIds = new Map<number, string>();
  const lockedSeasons = new Set<number>();
  for (const s of plan.seasons) {
    if (s.locked) lockedSeasons.add(s.year);
    const def = s.def;
    if (s.existingId) {
      seasonIds.set(s.year, s.existingId);
      if (!def) continue;
      const before = await tx.season.findUniqueOrThrow({ where: { id: s.existingId } });
      const data: Record<string, unknown> = {};
      const dps = pointsId(s.driverPointsSystem);
      const ops = pointsId(s.ownerPointsSystem);
      if (dps && !before.driverPointsSystemId) data.driverPointsSystemId = dps;
      else if (dps && before.driverPointsSystemId !== dps) warn("KEPT_EXISTING", `${s.year}: the season already uses a different driver points system; it was kept.`, at(def));
      if (ops && !before.ownerPointsSystemId) data.ownerPointsSystemId = ops;
      if (def.scheduledRaceCount !== null && before.scheduledRaceCount === null) data.scheduledRaceCount = def.scheduledRaceCount;
      if (def.notes && !before.notes) data.notes = def.notes;
      if (def.status && def.status !== before.status) {
        data.status = def.status;
      }
      if (def.canonStatus && before.canonStatus === "UNREVIEWED") data.canonStatus = def.canonStatus;
      if (Object.keys(data).length) {
        if (before.isLocked) {
          err("LOCKED_SEASON", `The ${s.year} season is locked; its settings cannot be changed by an import. Unlock it first (with a reason).`, at(def));
          continue;
        }
        const after = await tx.season.update({ where: { id: before.id }, data });
        await rec.updated("Season", before, after, `${s.year} season`);
        seasonsTouched.add(before.id);
      } else rec.skip("Season");
      if (def.summary) await upsertContent({ kind: "SEASON_SUMMARY", season: s.year, race: null, subject: null, title: def.summaryTitle ?? `The ${s.year} season`, body: def.summary }, { seasonId: before.id }, at(def));
      continue;
    }
    if (!world.premierSeriesId) {
      err("NO_SERIES", "There is no premier series to add seasons to. Create the series first (Admin → Series).");
      continue;
    }
    if (!def?.status) warn("SEASON_STATUS", `The ${s.year} season is created as "in progress": no champion is declared until you mark it complete${def ? "" : " (the import does not describe the season)"}.`, def ? at(def) : null);
    const row = await tx.season.create({
      data: {
        seriesId: world.premierSeriesId,
        year: s.year,
        status: def?.status ?? "IN_PROGRESS",
        driverPointsSystemId: pointsId(s.driverPointsSystem),
        ownerPointsSystemId: pointsId(s.ownerPointsSystem),
        scheduledRaceCount: def?.scheduledRaceCount ?? null,
        notes: def?.notes ?? null,
        canonStatus: canon(def?.canonStatus ?? null),
      },
    });
    await rec.created("Season", row, `${s.year} season`);
    seasonIds.set(s.year, row.id);
    seasonsTouched.add(row.id);
    if (def?.summary) await upsertContent({ kind: "SEASON_SUMMARY", season: s.year, race: null, subject: null, title: def.summaryTitle ?? `The ${s.year} season`, body: def.summary }, { seasonId: row.id }, at(def));
  }

  // Resolve every reference up front, so entity creation happens in a stable order.
  for (const kind of ["make", "model", "team", "track", "layout", "person"] as const) for (const r of plan.refs) if (r.kind === kind) await idFor(r.key);
  for (const r of plan.refs) if (r.kind === "person") {
    const id = ids.get(final(r.key)?.key ?? "");
    if (id && r.decision) await aliasesFor(id);
  }

  // ── races ──
  const raceOutcomes: RaceOutcome[] = [];
  const raceIds = new Map<string, string>();
  const nextSeq = new Map<string, number>();
  for (const pr of plan.races) {
    const seasonId = seasonIds.get(pr.season);
    if (!seasonId) {
      err("NO_SEASON", `${pr.label}: the season could not be created.`, pr.origin, pr.key);
      continue;
    }
    const outcome: RaceOutcome = {
      key: pr.key,
      label: pr.label,
      existingId: pr.existing?.id ?? null,
      outcome: pr.existing ? "identical" : "created",
      decision: pr.decision,
      needsDecision: false,
      locked: pr.locked,
      published: false,
      wasPublished: pr.existing?.resultsState === "PUBLISHED",
      changes: 0,
      raceFields: [],
      entries: { created: 0, updated: 0, deleted: 0 },
      details: [],
    };
    raceOutcomes.push(outcome);
    if (pr.existing && pr.decision === "skip") {
      outcome.outcome = "skipped";
      rec.skip("Race");
      raceIds.set(pr.key, pr.existing.id);
      continue;
    }
    rec.group = pr.key;
    const startIdx = rec.changes.length;
    const issuesBefore = issues.length;
    // Each race is written inside a savepoint, so a race the database refuses
    // (e.g. two drivers given the same finish) is reported on its own and the
    // rest of the preview still runs.
    let raceId: string | null;
    await tx.$executeRawUnsafe("SAVEPOINT import_race");
    try {
      raceId = await writeRace(pr, seasonId);
      await tx.$executeRawUnsafe("RELEASE SAVEPOINT import_race");
    } catch (e) {
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT import_race");
      rec.changes.length = startIdx;
      rec.group = null;
      const t = translatePrismaError(e);
      err("RACE_NOT_WRITABLE", `${pr.label} cannot be written: ${t instanceof Error ? t.message : String(t)} Correct the errors listed for this race.`, pr.origin, pr.key);
      outcome.outcome = "refused";
      continue;
    }
    rec.group = null;
    if (!raceId) {
      outcome.outcome = "refused";
      continue;
    }
    raceIds.set(pr.key, raceId);
    const mine = rec.changes.slice(startIdx);
    outcome.changes = mine.length;
    outcome.details = mine;
    outcome.raceFields = mine.find((c) => c.type === "Race" && c.op === "UPDATE" && c.id === raceId)?.fields ?? [];
    for (const c of mine) if (c.type === "RaceEntry") outcome.entries[c.op === "CREATE" ? "created" : c.op === "UPDATE" ? "updated" : "deleted"]++;
    if (pr.existing) {
      if (mine.length === 0) {
        outcome.outcome = "identical";
        rec.skip("Race");
      } else {
        outcome.outcome = "updated";
        outcome.needsDecision = pr.decision === null;
        if (pr.locked) {
          err("LOCKED_SEASON", `${pr.label}: the ${pr.season} season is locked, so this race cannot be changed. Skip it, or unlock the season (with a reason) first.`, pr.origin, pr.key);
          outcome.outcome = "refused";
        }
      }
    } else if (pr.locked) {
      err("LOCKED_SEASON", `${pr.label}: the ${pr.season} season is locked; no races can be added to it.`, pr.origin, pr.key);
      outcome.outcome = "refused";
    }
    if (mine.length) seasonsTouched.add(seasonId);
    const after = await tx.race.findUnique({ where: { id: raceId }, select: { resultsState: true } });
    outcome.published = after?.resultsState === "PUBLISHED";
    void issuesBefore;
  }

  async function writeRace(pr: PlanRace, seasonId: string): Promise<string | null> {
    const r = pr.race;
    const year = pr.season;
    const parts = new Set(pr.parts);
    // Race row
    const data: Record<string, unknown> = {};
    const given = new Set(pr.givenFields);
    const put = (field: string, value: unknown, when = true) => {
      if (when) data[field] = value;
    };
    if (r.track && given.has("track")) {
      const trackId = await idFor(trackRefKey(r.track));
      if (!trackId) {
        err("UNRESOLVED", `${pr.label}: the track "${r.track}" is not resolved.`, pr.origin, pr.key);
        return null;
      }
      put("trackId", trackId);
      put("layoutId", await idFor(layoutRefKey(r.track, r.layout, year)));
    }
    if (r.date) {
      const d = pdate(r.date);
      put("date", d.date);
      put("datePrecision", d.precision);
    }
    if (r.originalDate) put("originalDate", pdate(r.originalDate).date);
    const simple = ["name", "round", "sequence", "type", "status", "poleMethod", "lapLeadersComplete", "countsForPoints", "countsForWins", "countsForStats", "scheduledLaps", "actualLaps", "durationSeconds", "attendance", "marginOfVictory", "marginLaps", "cautions", "cautionLaps", "leaders", "leadChanges", "shortenedReason", "weatherOutcome", "weather", "rain", "trackConditions", "temperatureF", "weatherDelayCount", "weatherDelayMinutes", "weatherNotes", "fastestLapNumber", "notes", "canonStatus"] as const;
    for (const f of simple) if ((r as Record<string, unknown>)[f] !== null) put(f, (r as Record<string, unknown>)[f]);
    for (const [from, to] of [["scheduledDistanceMiles", "scheduledDistanceMiles"], ["actualDistanceMiles", "actualDistanceMiles"], ["averageSpeedMph", "averageSpeedMph"], ["purse", "totalPurse"], ["marginSeconds", "marginSeconds"], ["fastestLapTimeSec", "fastestLapTimeSec"], ["fastestLapSpeedMph", "fastestLapSpeedMph"]] as const)
      if (r[from] !== null) put(to, dec(r[from]));
    if (r.pole && norm(r.pole) === "none") put("poleNotAwarded", true);

    let raceId: string;
    if (pr.existing) {
      raceId = pr.existing.id;
      const before = await tx.race.findUniqueOrThrow({ where: { id: raceId } });
      if (parts.has("entries") && r.status === null && before.status !== "COMPLETED" && before.status !== "CANCELLED") data.status = "COMPLETED";
      if (data.round !== undefined && data.round !== before.round) {
        const clash = await tx.race.findFirst({ where: { seasonId, round: data.round as number, NOT: { id: raceId } } });
        if (clash) {
          err("ROUND_TAKEN", `${pr.label}: round ${data.round} is already "${clash.name}" in the archive.`, pr.origin, pr.key);
          return null;
        }
      }
      if (data.name && data.name !== before.name) data.slug = await resolveSlug(tx, "race", null, data.name as string, raceId, { seasonId });
      const changed = Object.entries(data).filter(([k, v]) => !same((before as Record<string, unknown>)[k], v));
      if (changed.length) {
        const after = await tx.race.update({ where: { id: raceId }, data: Object.fromEntries(changed) });
        await rec.updated("Race", before, after, pr.label);
      }
    } else {
      if (data.round !== undefined && data.round !== null) {
        const clash = await tx.race.findFirst({ where: { seasonId, round: data.round as number } });
        if (clash) {
          err("ROUND_TAKEN", `${pr.label}: round ${data.round} of ${year} is already "${clash.name}" in the archive.`, pr.origin, pr.key);
          return null;
        }
      }
      if (!data.trackId || !r.name) return null;
      if (data.sequence === undefined) {
        let n = nextSeq.get(seasonId);
        if (n === undefined) n = ((await tx.race.aggregate({ where: { seasonId }, _max: { sequence: true } }))._max.sequence ?? 0) + 1;
        const seq = (r.round ?? 0) > 0 && !(await tx.race.findFirst({ where: { seasonId, sequence: r.round! } })) ? r.round! : n;
        data.sequence = seq;
        nextSeq.set(seasonId, Math.max(n, seq + 1));
      }
      if (data.type && data.type !== "POINTS" && data.countsForPoints === undefined) data.countsForPoints = false;
      if (data.type === "EXHIBITION" && data.countsForStats === undefined) data.countsForStats = false;
      if (data.status === undefined) data.status = r.entries.length ? "COMPLETED" : "SCHEDULED";
      if (data.canonStatus === undefined) data.canonStatus = options.defaultCanon;
      const slug = await resolveSlug(tx, "race", null, r.name, undefined, { seasonId });
      const row = await tx.race.create({ data: { ...(data as object), name: r.name, seasonId, slug, trackId: data.trackId as string } as Prisma.RaceUncheckedCreateInput });
      await rec.created("Race", row, pr.label);
      raceId = row.id;
    }

    const race = await tx.race.findUniqueOrThrow({ where: { id: raceId } });
    const lapsN = race.actualLaps ?? race.scheduledLaps;
    void lapsN;

    // Entries
    let entries = await tx.raceEntry.findMany({ where: { raceId }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] });
    const entryLabel = (e: { carNumber: string | null; driverId: string | null; recordedDriverName: string | null }) => `${e.carNumber ? `#${e.carNumber} ` : ""}${(e.driverId && labels.get(e.driverId)) || e.recordedDriverName || "unknown driver"}`;
    const driverOf = async (written: string | null) => {
      if (!written) return { driverId: null as string | null, name: null as string | null };
      const id = await idFor(personRefKey(written));
      return { driverId: id, name: id ? null : written.trim() };
    };
    const findEntry = (list: typeof entries, d: { driverId: string | null; name: string | null }, car: string | null) =>
      list.find((e) => (d.driverId ? e.driverId === d.driverId : d.name ? norm(e.recordedDriverName ?? "") === norm(d.name) : false) && (!car || !e.carNumber || e.carNumber === car)) ??
      (car ? list.find((e) => e.carNumber === car && !d.driverId && !d.name) : undefined);

    async function entryData(e: BEntry, sortOrder: number) {
      const d = await driverOf(e.driver);
      const sub = e.substituteFor ? await idFor(personRefKey(e.substituteFor)) : null;
      const crew = e.crewChief ? await idFor(personRefKey(e.crewChief)) : null;
      const teamId = e.team ? await idFor(teamRefKey(e.team)) : null;
      const manufacturerId = e.make ? await idFor(makeRefKey(e.make)) : null;
      const carModelId = e.make && e.model ? await idFor(modelRefKey(e.make, e.model)) : null;
      const outcome = e.status ?? (e.finish !== null ? "FINISHED" : "UNKNOWN");
      const out: Record<string, unknown> = {
        driverId: d.driverId,
        recordedDriverName: d.name,
        substituteForId: sub,
        teamId,
        carNumber: e.carNumber,
        manufacturerId,
        carModelId,
        sponsor: e.sponsor,
        crewChiefId: crew,
        entryOutcome: outcome,
        qualifyingPosition: e.qualifyingPosition,
        qualifyingSpeedMph: dec(e.qualifyingSpeedMph),
        qualifyingTimeSec: dec(e.qualifyingTimeSec),
        qualifyingNote: e.qualifyingNote,
        startPosition: e.start,
        finishPosition: e.finish,
        lapsCompleted: e.laps,
        lapsLed: e.lapsLed,
        ledLap: e.ledLap,
        finishStatusText: e.reason ?? (e.status === "FINISHED" || (!e.status && e.finish !== null) ? "Running" : null),
        finishStatusCategory: outcome === "FINISHED" ? "RUNNING" : null,
        prizeMoney: dec(e.prizeMoney),
        pointsEligible: e.pointsEligible ?? true,
        notes: e.notes,
        sortOrder,
      };
      if (e.canonStatus) out.canonStatus = e.canonStatus;
      return out;
    }

    if (parts.has("entries")) {
      // Match incoming rows to existing entries: by driver, else by finish position.
      const incoming: { e: BEntry; data: Record<string, unknown> }[] = [];
      for (const [i, e] of r.entries.entries()) incoming.push({ e, data: await entryData(e, i) });
      const used = new Set<string>();
      const pairs: { e: BEntry; data: Record<string, unknown>; existing: (typeof entries)[number] | null }[] = [];
      for (const x of incoming) {
        let hit = entries.find((y) => !used.has(y.id) && ((x.data.driverId && y.driverId === x.data.driverId) || (!x.data.driverId && x.data.recordedDriverName && norm(y.recordedDriverName ?? "") === norm(String(x.data.recordedDriverName)))) && (!x.e.carNumber || !y.carNumber || y.carNumber === x.e.carNumber));
        if (!hit && x.e.finish !== null) hit = entries.find((y) => !used.has(y.id) && y.finishPosition === x.e.finish);
        if (hit) used.add(hit.id);
        pairs.push({ ...x, existing: hit ?? null });
      }
      // Free finish positions that move, so reordering never collides.
      for (const p of pairs) if (p.existing && p.existing.finishPosition !== null && p.existing.finishPosition !== p.data.finishPosition) await tx.raceEntry.update({ where: { id: p.existing.id }, data: { finishPosition: null } });
      for (const e of entries) {
        if (used.has(e.id)) continue;
        await tx.raceEntry.delete({ where: { id: e.id } });
        await rec.deleted("RaceEntry", e, entryLabel(e));
      }
      for (const p of pairs) {
        if (p.existing) {
          // A value the source does not give keeps the archived value: unknown never erases known.
          const given = Object.entries(p.data).filter(([k, v]) => k !== "sortOrder" && (v !== null || k === "finishPosition") && !(k in DERIVED_ENTRY && !entryGives(p.e, k)));
          const changed = Object.fromEntries(given.filter(([k, v]) => k === "finishPosition" || !same((p.existing as Record<string, unknown>)[k], v)));
          if (changed.finishPosition === null && p.existing.finishPosition === null) delete changed.finishPosition;
          const after = await tx.raceEntry.update({ where: { id: p.existing.id }, data: changed });
          await rec.updated("RaceEntry", p.existing, after, entryLabel(after));
          claims.push({ kind: "entry", raceId, entryId: after.id, printed: p.e.points, label: `${pr.label}: ${entryLabel(after)}`, origin: at(p.e) });
          for (const rel of p.e.relief) await addRelief(after.id, rel, entryLabel(after));
        } else {
          const row = await tx.raceEntry.create({ data: { ...(p.data as object), raceId } as Prisma.RaceEntryUncheckedCreateInput });
          await rec.created("RaceEntry", row, entryLabel(row));
          claims.push({ kind: "entry", raceId, entryId: row.id, printed: p.e.points, label: `${pr.label}: ${entryLabel(row)}`, origin: at(p.e) });
          for (const rel of p.e.relief) await addRelief(row.id, rel, entryLabel(row));
        }
      }
      entries = await tx.raceEntry.findMany({ where: { raceId }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] });
    }

    async function addRelief(entryId: string, rel: BEntry["relief"][number], entryText: string) {
      if (!rel.driver) return;
      const personId = await idFor(personRefKey(rel.driver));
      if (!personId) {
        warn("RELIEF_NOT_LINKED", `${pr.label}: relief driver "${rel.driver}" is not linked to a person and was not recorded.`, pr.origin, pr.key);
        return;
      }
      const exists = await tx.reliefDriver.findFirst({ where: { entryId, personId } });
      if (exists) return;
      const row = await tx.reliefDriver.create({ data: { entryId, personId, fromLap: rel.fromLap, toLap: rel.toLap, lapsDriven: rel.lapsDriven, notes: rel.notes } });
      await rec.created("ReliefDriver", row, `${rel.driver} relieved ${entryText}`);
    }

    // Qualifying rows: onto the matching entry, else a new non-starter entry.
    if (parts.has("qualifying")) {
      for (const q of r.qualifying) {
        const d = await driverOf(q.driver);
        const hit = findEntry(entries, d, q.carNumber);
        const fields: Record<string, unknown> = {};
        if (q.qualifyingPosition !== null) fields.qualifyingPosition = q.qualifyingPosition;
        if (q.qualifyingSpeedMph !== null) fields.qualifyingSpeedMph = dec(q.qualifyingSpeedMph);
        if (q.qualifyingTimeSec !== null) fields.qualifyingTimeSec = dec(q.qualifyingTimeSec);
        if (q.qualifyingNote !== null) fields.qualifyingNote = q.qualifyingNote;
        if (q.start !== null) fields.startPosition = q.start;
        if (hit) {
          const changed = Object.fromEntries(Object.entries(fields).filter(([k, v]) => !same((hit as Record<string, unknown>)[k], v)));
          if (Object.keys(changed).length) {
            const after = await tx.raceEntry.update({ where: { id: hit.id }, data: changed });
            await rec.updated("RaceEntry", hit, after, entryLabel(after));
          }
        } else {
          const data = await entryData({ ...q, status: q.status ?? (entries.length ? "DID_NOT_QUALIFY" : "UNKNOWN") }, entries.length);
          const row = await tx.raceEntry.create({ data: { ...(data as object), raceId } as Prisma.RaceEntryUncheckedCreateInput });
          await rec.created("RaceEntry", row, entryLabel(row));
        }
        entries = await tx.raceEntry.findMany({ where: { raceId }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] });
      }
    }

    // Lap leaders: segments become LeadSegments; plain totals become laps led.
    if (parts.has("leaders")) {
      const segs: { entryId: string; fromLap: number; toLap: number }[] = [];
      for (const l of r.lapLeaders) {
        const d = await driverOf(l.driver);
        const e = findEntry(entries, d, l.carNumber);
        if (!e) {
          err("LEADER_NOT_ENTERED", `${pr.label}: lap leader ${l.driver} is not an entry in this race.`, at(l), pr.key);
          continue;
        }
        if (l.mostLaps === true) {
          const cur = await tx.race.findUniqueOrThrow({ where: { id: raceId } });
          if (cur.mostLapsLedEntryId && cur.mostLapsLedEntryId !== e.id) {
            err("MOST_LED_CONFLICT", `${pr.label}: the archive names a different most-laps leader than ${l.driver}.`, at(l), pr.key);
            continue;
          }
          if (cur.mostLapsLedEntryId !== e.id) {
            const after = await tx.race.update({ where: { id: raceId }, data: { mostLapsLedEntryId: e.id } });
            await rec.updated("Race", cur, after, pr.label);
          }
        }
        if (l.lapsLed === null && l.fromLap === null && l.toLap === null) {
          // Documented leader without a lap count: led at least one lap.
          if (e.lapsLed === 0 || e.ledLap === false) {
            err("LED_LAP_CONFLICT", `${pr.label}: the archive says ${entryLabel(e)} led no laps; the import lists them as a leader.`, at(l), pr.key);
            continue;
          }
          if (e.ledLap !== true && e.lapsLed === null) {
            const after = await tx.raceEntry.update({ where: { id: e.id }, data: { ledLap: true } });
            await rec.updated("RaceEntry", e, after, entryLabel(after));
          }
          continue;
        }
        if (l.fromLap !== null && l.toLap !== null) segs.push({ entryId: e.id, fromLap: l.fromLap, toLap: l.toLap });
        else if (l.lapsLed !== null && e.lapsLed !== l.lapsLed) {
          if (e.lapsLed !== null && r.entries.length === 0) {
            err("LAPS_LED_MISMATCH", `${pr.label}: the archive has ${entryLabel(e)} leading ${e.lapsLed} laps; the import says ${l.lapsLed}.`, at(l), pr.key);
            continue;
          }
          const after = await tx.raceEntry.update({ where: { id: e.id }, data: { lapsLed: l.lapsLed } });
          await rec.updated("RaceEntry", e, after, entryLabel(after));
        }
      }
      if (segs.length) {
        const existing = await tx.leadSegment.findMany({ where: { raceId }, orderBy: { fromLap: "asc" } });
        const key = (s: { entryId: string; fromLap: number; toLap: number }) => `${s.entryId}:${s.fromLap}:${s.toLap}`;
        const want = [...segs].sort((a, b) => a.fromLap - b.fromLap);
        if (existing.map(key).join() !== want.map(key).join()) {
          for (const s of existing) {
            await tx.leadSegment.delete({ where: { id: s.id } });
            await rec.deleted("LeadSegment", s, `Laps ${s.fromLap}–${s.toLap}`);
          }
          for (const s of want) {
            const row = await tx.leadSegment.create({ data: { raceId, ...s } });
            await rec.created("LeadSegment", row, `Laps ${s.fromLap}–${s.toLap} led by ${entryLabel(entries.find((e) => e.id === s.entryId)!)}`);
          }
          // Laps led follow the segments where the entry gives none.
          const totals = new Map<string, number>();
          for (const s of want) totals.set(s.entryId, (totals.get(s.entryId) ?? 0) + s.toLap - s.fromLap + 1);
          for (const [entryId, n] of totals) {
            const e = entries.find((x) => x.id === entryId)!;
            if (e.lapsLed === null) {
              const after = await tx.raceEntry.update({ where: { id: entryId }, data: { lapsLed: n } });
              await rec.updated("RaceEntry", e, after, entryLabel(after));
            }
          }
          entries = await tx.raceEntry.findMany({ where: { raceId }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] });
        }
      }
    }

    // Pole and fastest lap
    if (parts.has("pole") && r.pole && norm(r.pole) !== "none") {
      const e = findEntry(entries, await driverOf(r.pole), null);
      if (!e) err("POLE_NOT_ENTERED", `${pr.label}: the pole winner ${r.pole} is not an entry.`, pr.origin, pr.key);
      else if (race.poleEntryId !== e.id) {
        const after = await tx.race.update({ where: { id: raceId }, data: { poleEntryId: e.id, poleNotAwarded: false } });
        await rec.updated("Race", race, after, pr.label);
      }
    }
    if (parts.has("fastest") && r.fastestLapDriver) {
      const { name, car } = splitCar(r.fastestLapDriver);
      const e = findEntry(entries, await driverOf(name), car);
      const cur = await tx.race.findUniqueOrThrow({ where: { id: raceId } });
      if (!e) err("FASTEST_NOT_ENTERED", `${pr.label}: the fastest-lap driver ${r.fastestLapDriver} is not an entry.`, pr.origin, pr.key);
      else if (cur.fastestLapEntryId !== e.id) {
        const after = await tx.race.update({ where: { id: raceId }, data: { fastestLapEntryId: e.id } });
        await rec.updated("Race", cur, after, pr.label);
      }
    }

    // Cautions, red flags, weather delays: an incoming list replaces the archived one.
    if (parts.has("cautions")) {
      const want: { number: number; startLap: number | null; greenLap: number | null; laps: number | null; reason: string | null; notes: string | null; involved: { p: string; id: string | null }[] }[] = [];
      for (const [i, c] of r.cautionList.entries()) {
        const involved: { p: string; id: string | null }[] = [];
        for (const p of c.involved) involved.push({ p, id: await idFor(personRefKey(p)) });
        want.push({ number: i + 1, startLap: c.startLap, greenLap: c.greenLap, laps: c.laps ?? (c.startLap !== null && c.greenLap !== null ? c.greenLap - c.startLap : null), reason: c.reason, notes: c.notes, involved });
      }
      const existing = await tx.caution.findMany({ where: { raceId }, orderBy: { number: "asc" }, include: { involved: true } });
      const sig = (c: { number: number; startLap: number | null; greenLap: number | null; laps: number | null; reason: string | null; notes: string | null }, inv: string[]) => JSON.stringify([c.number, c.startLap, c.greenLap, c.laps, c.reason, c.notes, [...inv].sort()]);
      const entrants = new Set(entries.map((e) => e.driverId).filter(Boolean));
      for (const c of want) for (const x of c.involved) {
        if (!x.id) warn("CAUTION_DRIVER_NOT_LINKED", `${pr.label}: "${x.p}" (caution ${c.number}) is not linked to a person and was left out.`, pr.origin, pr.key);
        else if (!entrants.has(x.id)) err("CAUTION_DRIVER_NOT_ENTERED", `${pr.label}: ${x.p}, involved in caution ${c.number}, is not an entry in this race.`, pr.origin, pr.key);
      }
      const wantSig = want.map((c) => sig(c, c.involved.map((x) => x.id).filter((x): x is string => !!x)));
      const haveSig = existing.map((c) => sig(c, c.involved.map((x) => x.personId)));
      if (wantSig.join("\n") !== haveSig.join("\n")) {
        for (const c of existing) {
          const { involved, ...row } = c;
          await tx.caution.delete({ where: { id: c.id } });
          // Keep who was involved, so a rollback can restore it.
          const snap: { id: string } = Object.assign({ involvedPersonIds: involved.map((x) => x.personId) }, row);
          await rec.deleted("Caution", snap, `Caution ${c.number}`);
        }
        for (const c of want) {
          const { involved, ...data } = c;
          const row = await tx.caution.create({ data: { ...data, raceId } });
          const people = [...new Set(involved.map((x) => x.id).filter((x): x is string => !!x && entrants.has(x)))];
          if (people.length) await tx.cautionDriver.createMany({ data: people.map((personId) => ({ cautionId: row.id, personId })) });
          await rec.created("Caution", row, `Caution ${c.number}${c.reason ? ` (${c.reason})` : ""}`);
        }
      } else rec.skip("Caution", existing.length);
    }
    if (parts.has("redFlags")) {
      const want = r.redFlags.map((f, i) => ({ number: i + 1, lap: f.lap, durationMinutes: f.durationMinutes, reason: f.reason, notes: f.notes }));
      await replaceList("RedFlag", "redFlag", raceId, want, (x) => `Red flag ${x.number}`);
    }
    if (parts.has("delays")) {
      const want = r.weatherDelays.map((d, i) => ({ sequence: i + 1, lap: d.lap, durationMinutes: d.durationMinutes, reason: d.reason, notes: d.notes }));
      await replaceList("WeatherDelay", "weatherDelay", raceId, want, (x) => `Weather delay ${x.sequence}`);
    }
    if (parts.has("dataStatus")) {
      for (const [category, status] of Object.entries(r.dataStatus)) {
        if (!status) continue;
        const where = { raceId_category: { raceId, category: category as "RESULTS" } };
        const before = await tx.raceDataStatus.findUnique({ where });
        if (before?.status === status) continue;
        const after = await tx.raceDataStatus.upsert({ where, create: { raceId, category: category as "RESULTS", status }, update: { status } });
        const withId = <T extends object>(row: T) => ({ id: `${raceId}:${category}`, ...row });
        if (before) await rec.updated("RaceDataStatus", withId(before), withId(after), `${pr.label}: ${category.toLowerCase()} data`);
        else await rec.created("RaceDataStatus", withId(after), `${pr.label}: ${category.toLowerCase()} data ${status.toLowerCase()}`);
      }
    }
    if (r.recap) await upsertContent({ kind: "RACE_RECAP", season: year, race: null, subject: null, title: r.recapTitle ?? r.name ?? pr.label, body: r.recap }, { raceId }, pr.origin);

    // Results state, validation and publishing.
    const now = await tx.race.findUniqueOrThrow({ where: { id: raceId } });
    const entryCount = await tx.raceEntry.count({ where: { raceId } });
    if (entryCount && now.resultsState === "NOT_ENTERED") {
      const after = await tx.race.update({ where: { id: raceId }, data: { resultsState: "DRAFT" } });
      await rec.updated("Race", now, after, pr.label);
    }
    if (entryCount) {
      const a = await analyzeOneRace(tx, raceId);
      for (const i of a?.analysis.stat.issues ?? []) {
        if (i.level === "error") err(`RACE_${i.code}`, `${pr.label}: ${i.message}`, pr.origin, pr.key);
        else if (i.code !== "VERIFIED_WITH_GAPS") warn(`RACE_${i.code}`, `${pr.label}: ${i.message}`, pr.origin, pr.key);
      }
      const blocking = (a?.analysis.stat.issues ?? []).some((i) => i.level === "error");
      const cur = await tx.race.findUniqueOrThrow({ where: { id: raceId } });
      if (options.results === "publish" && !blocking && cur.status === "COMPLETED" && cur.resultsState !== "PUBLISHED") {
        const after = await tx.race.update({ where: { id: raceId }, data: { resultsState: "PUBLISHED", resultsPublishedAt: new Date() } });
        await rec.updated("Race", cur, after, pr.label);
      }
      if (options.results === "publish" && cur.status !== "COMPLETED" && cur.resultsState !== "PUBLISHED") warn("NOT_PUBLISHED", `${pr.label}: results were saved as a draft because the race is ${cur.status.toLowerCase()}, not completed.`, pr.origin, pr.key);
      // Printed points are only compared, never stored.
      if (a) {
        for (const c of claims) {
          if (c.kind !== "entry" || c.raceId !== raceId || c.printed === null) continue;
          const p = a.points.get(c.entryId);
          if (!a.hasPointsSystem) {
            warn("POINTS_UNCHECKED", `${pr.label}: printed points cannot be checked because the season has no points system.`, pr.origin, pr.key);
            break;
          }
          if (!p?.applicable) warn("POINTS_NOT_APPLICABLE", `${c.label}: the source prints ${c.printed} points but this entry earns no championship points here.`, c.origin, pr.key);
          else if (p.driver !== null && Math.abs(p.driver - c.printed) > 0.001) warn("POINTS_MISMATCH", `${c.label}: the source prints ${c.printed} points; the points system gives ${p.driver}.`, c.origin, pr.key);
        }
      }
    }
    return raceId;
  }

  async function replaceList<T extends Record<string, unknown>>(type: EntityType, model: "redFlag" | "weatherDelay", raceId: string, want: T[], label: (x: T) => string) {
    const d = (tx as unknown as Record<string, { findMany: (a: object) => Promise<({ id: string } & Record<string, unknown>)[]>; delete: (a: object) => Promise<unknown>; create: (a: object) => Promise<{ id: string } & Record<string, unknown>> }>)[model]!;
    const existing = await d.findMany({ where: { raceId }, orderBy: { [type === "RedFlag" ? "number" : "sequence"]: "asc" } });
    const fields = want[0] ? Object.keys(want[0]) : [];
    const sig = (x: Record<string, unknown>) => JSON.stringify(fields.map((f) => x[f] ?? null));
    if (existing.length === want.length && existing.every((x, i) => sig(x) === sig(want[i]!))) {
      rec.skip(type, existing.length);
      return;
    }
    for (const x of existing) {
      await d.delete({ where: { id: x.id } });
      await rec.deleted(type, x, label(x as unknown as T));
    }
    for (const x of want) {
      const row = await d.create({ data: { ...x, raceId } });
      await rec.created(type, row, label(x));
    }
  }

  // ── adjustments ──
  const findRace = async (seasonId: string, season: number, ref: string | null) => {
    if (!ref) return null;
    const pr = plan.races.find((x) => x.season === season && raceRefMatches(ref, { ...x.race, slug: null }));
    if (pr && raceIds.has(pr.key)) return raceIds.get(pr.key)!;
    const rs = await tx.race.findMany({ where: { seasonId } });
    const hit = rs.filter((x) => raceRefMatches(ref, { round: x.round, name: x.name, date: x.date ? x.date.toISOString().slice(0, 10) : null, slug: x.slug }));
    return hit.length === 1 ? hit[0]!.id : null;
  };
  for (const a of bundle.adjustments) {
    if (a.season === null || a.delta === null || !a.reason) continue;
    const seasonId = seasonIds.get(a.season) ?? world.seasons.find((s) => s.year === a.season)?.id;
    if (!seasonId) {
      err("UNKNOWN_SEASON", `Adjustment: there is no ${a.season} season.`, at(a));
      continue;
    }
    if (lockedSeasons.has(a.season)) {
      err("LOCKED_SEASON", `Adjustment: the ${a.season} season is locked.`, at(a));
      continue;
    }
    const personId = a.driver ? await idFor(personRefKey(a.driver)) : null;
    const teamId = a.team ? await idFor(teamRefKey(a.team)) : null;
    if (a.driver && !personId) {
      err("UNRESOLVED", `Adjustment: driver "${a.driver}" is not linked to a person.`, at(a));
      continue;
    }
    const raceId = await findRace(seasonId, a.season, a.race);
    if (a.race && !raceId) warn("UNKNOWN_RACE", `Adjustment: race "${a.race}" was not found; the adjustment is recorded for the season.`, at(a));
    const championship = a.championship ?? "DRIVER";
    const dup = await tx.pointsAdjustment.findFirst({ where: { seasonId, championship, personId, teamId, carNumber: a.carNumber, delta: a.delta, reason: a.reason } });
    if (dup) {
      rec.skip("PointsAdjustment");
      continue;
    }
    const row = await tx.pointsAdjustment.create({ data: { seasonId, championship, personId, teamId, carNumber: a.carNumber, raceId, delta: a.delta, reason: a.reason } });
    await rec.created("PointsAdjustment", row, `${a.delta > 0 ? "+" : ""}${a.delta} ${championship.toLowerCase()} points (${a.driver ?? a.team})`);
    seasonsTouched.add(seasonId);
  }

  // ── content files ──
  for (const c of bundle.content) {
    if (!c.kind || !c.body) continue;
    const o = at(c);
    let target: Partial<Record<"raceId" | "seasonId" | "personId" | "teamId" | "trackId" | "manufacturerId", string>> | null = null;
    if (c.kind === "SEASON_SUMMARY" && c.season) {
      const id = seasonIds.get(c.season) ?? world.seasons.find((s) => s.year === c.season)?.id;
      if (id) target = { seasonId: id };
    } else if (c.kind === "RACE_RECAP" && c.season) {
      const sid = seasonIds.get(c.season) ?? world.seasons.find((s) => s.year === c.season)?.id;
      const rid = sid ? await findRace(sid, c.season, c.race) : null;
      if (rid) target = { raceId: rid };
    } else if (c.subject) {
      const key = c.kind === "BIOGRAPHY" ? personRefKey(c.subject) : c.kind === "TEAM_HISTORY" ? teamRefKey(c.subject) : c.kind === "TRACK_HISTORY" ? trackRefKey(c.subject) : makeRefKey(c.subject);
      const id = await idFor(key);
      const field = c.kind === "BIOGRAPHY" ? "personId" : c.kind === "TEAM_HISTORY" ? "teamId" : c.kind === "TRACK_HISTORY" ? "trackId" : "manufacturerId";
      if (id) target = { [field]: id };
    }
    if (!target) {
      err("CONTENT_TARGET", `${c.kind.replace(/_/g, " ").toLowerCase()} "${c.title ?? ""}": what it is about was not found.`, o);
      continue;
    }
    await upsertContent(c, target, o);
  }

  // ── divergence notes ──
  for (const d of bundle.divergenceNotes) {
    if (!d.title || !d.alternateOutcome) continue;
    let entityId: string | null = null;
    if (d.entity && d.entityType) {
      if (d.entityType === "Person") entityId = await idFor(personRefKey(d.entity));
      else if (d.entityType === "Team") entityId = await idFor(teamRefKey(d.entity));
      else if (d.entityType === "Track") entityId = await idFor(trackRefKey(d.entity));
      else if (d.entityType === "Season") entityId = seasonIds.get(Number(d.entity)) ?? world.seasons.find((s) => s.year === Number(d.entity))?.id ?? null;
      else if (d.entityType === "Race") {
        const m = /^(\d{4})\s*[/|]\s*(.+)$/.exec(d.entity);
        const year = m ? Number(m[1]) : d.year;
        const ref = m ? m[2]!.trim() : d.entity;
        const sid = year ? seasonIds.get(year) ?? world.seasons.find((s) => s.year === year)?.id : null;
        entityId = sid && year ? await findRace(sid, year, ref) : null;
      }
      if (!entityId) warn("DIVERGENCE_TARGET", `Divergence note "${d.title}": ${d.entityType} "${d.entity}" was not found; the note is saved without a link.`, at(d));
    }
    const dup = await tx.divergenceNote.findFirst({ where: { title: d.title, year: d.year } });
    if (dup) {
      rec.skip("DivergenceNote");
      continue;
    }
    const row = await tx.divergenceNote.create({
      data: { title: d.title, year: d.year, entityType: d.entityType, entityId, realWorldOutcome: d.realWorldOutcome, alternateOutcome: d.alternateOutcome, rationale: d.rationale, consequences: d.consequences, status: d.status ?? "ALTERED" },
    });
    await rec.created("DivergenceNote", row, d.title);
  }

  // Standings claims are checked after the statistics rebuild.
  for (const s of bundle.standings) claims.push({ kind: "standing", standing: s, origin: at(s) });

  // ── totals ──
  const counts: Record<string, Counts> = {};
  const bump = (t: string, k: keyof Counts, n = 1) => {
    counts[t] ??= { created: 0, updated: 0, deleted: 0, skipped: 0 };
    counts[t][k] += n;
  };
  for (const c of rec.changes) bump(c.type, c.op === "CREATE" ? "created" : c.op === "UPDATE" ? "updated" : "deleted");
  for (const [t, n] of Object.entries(rec.skipped)) bump(t, "skipped", n);
  const totals = Object.values(counts).reduce((a, c) => ({ created: a.created + c.created, updated: a.updated + c.updated, deleted: a.deleted + c.deleted, skipped: a.skipped + c.skipped }), { created: 0, updated: 0, deleted: 0, skipped: 0 });
  const createdIds = new Set(rec.changes.filter((c) => c.op === "CREATE").map((c) => `${c.type}:${c.id}`));
  const updatesExisting = rec.changes.some((c) => c.op !== "CREATE" && !createdIds.has(`${c.type}:${c.id}`));
  const changesPublished = raceOutcomes.some((o) => o.wasPublished && o.changes > 0);
  return {
    counts,
    totals,
    changes: rec.changes,
    races: raceOutcomes,
    issues,
    affectsStats: rec.changes.some((c) => STATS_TYPES.has(c.type)),
    updatesExisting,
    changesPublished,
    seasonsTouched: [...seasonsTouched],
    claims,
    resolveRef: async (key: string) => (refs.has(key) ? idFor(key) : null),
  };
}

export type Claim =
  | { kind: "entry"; raceId: string; entryId: string; printed: number | null; label: string; origin: Origin | null }
  | { kind: "standing"; standing: Bundle["standings"][number]; origin: Origin | null };

/** Compare printed championship standings with the rebuilt ones. Run after the statistics rebuild. */
export async function checkStandings(tx: Tx, claims: Claim[], resolve: (kind: "person" | "team", written: string) => Promise<string | null>): Promise<ImportIssue[]> {
  const out: ImportIssue[] = [];
  for (const c of claims) {
    if (c.kind !== "standing") continue;
    const s = c.standing;
    if (s.season === null) continue;
    const season = await tx.season.findFirst({ where: { year: s.season, series: { isPremier: true } } });
    if (!season) continue;
    const championship = s.championship ?? "DRIVER";
    let round: number | null = null;
    if (s.afterRace) {
      const races = await tx.race.findMany({ where: { seasonId: season.id, round: { not: null } } });
      const hit = races.filter((x) => raceRefMatches(s.afterRace!, { round: x.round, name: x.name, date: x.date ? x.date.toISOString().slice(0, 10) : null, slug: x.slug }));
      round = hit[0]?.round ?? null;
    } else round = (await tx.standingsRow.aggregate({ where: { seasonId: season.id, championship }, _max: { round: true } }))._max.round;
    if (round === null) {
      out.push({ level: "warning", code: "STANDINGS_UNCHECKED", message: `${s.season} ${championship.toLowerCase()} standings${s.afterRace ? ` after ${s.afterRace}` : ""} cannot be checked: no calculated standings (are the results published?).`, origin: c.origin ?? undefined });
      continue;
    }
    const who = championship === "DRIVER" ? s.driver : `${s.team ?? ""} #${s.carNumber ?? ""}`;
    let row = null;
    if (championship === "DRIVER" && s.driver) {
      const id = await resolve("person", s.driver);
      if (id) row = await tx.standingsRow.findFirst({ where: { seasonId: season.id, championship, round, driverId: id } });
    } else if (s.team && s.carNumber) {
      const id = await resolve("team", s.team);
      if (id) row = await tx.standingsRow.findFirst({ where: { seasonId: season.id, championship, round, teamId: id, carNumber: s.carNumber } });
    }
    if (!row) {
      out.push({ level: "warning", code: "STANDINGS_MISMATCH", message: `${s.season} standings: ${who} is listed by the source but has no calculated standings line.`, origin: c.origin ?? undefined });
      continue;
    }
    const diffs: string[] = [];
    if (s.points !== null && Math.abs(Number(row.points) - s.points) > 0.001) diffs.push(`points ${s.points} printed, ${Number(row.points)} calculated`);
    if (s.position !== null && row.position !== s.position) diffs.push(`position ${s.position} printed, ${row.position} calculated`);
    if (s.wins !== null && row.wins !== s.wins) diffs.push(`wins ${s.wins} printed, ${row.wins} calculated`);
    if (diffs.length) out.push({ level: "warning", code: "STANDINGS_MISMATCH", message: `${s.season} standings, ${who}: ${diffs.join("; ")}.`, origin: c.origin ?? undefined });
  }
  return out;
}
