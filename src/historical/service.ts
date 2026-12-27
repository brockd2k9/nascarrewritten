import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { audited, type Actor } from "@/domain/audit";
import { slugify } from "@/lib/slug";
import { GRAND_NATIONAL_SLUG } from "@/lib/series";
import { DomainError } from "@/lib/validation/form";
import { parseHistorical, type ParsedLine } from "./parse";

/**
 * The real-life reference import workflow: preview (parse, validate, match),
 * then approve or reject. Every step is audited. Nothing here touches result,
 * entry, standings or statistics tables.
 */

export interface PreviewLine extends ParsedLine {
  personId: string | null;
  personName: string | null;
  seriesId: string | null;
}
export interface ImportReport {
  errors: string[];
  lines: PreviewLine[];
  counts: { rows: number; valid: number; invalid: number; matched: number; unmatched: number; unverified: number };
}

/** "cup" / "gn", a series' slug, name or short name; the real second series' names map to Grand National. */
async function seriesMatcher() {
  const all = await db.series.findMany({ select: { id: true, slug: true, name: true, shortName: true, isPremier: true } });
  const cup = all.find((s) => s.isPremier);
  const gn = all.find((s) => s.slug === GRAND_NATIONAL_SLUG);
  return (input: string): { id: string | null; warning: string | null } => {
    const k = input.trim().toLowerCase();
    if (["cup", "winston cup", "nascar winston cup series", "nascar cup series"].includes(k) && cup) return { id: cup.id, warning: null };
    if (["gn", "grand national"].includes(k) && gn) return { id: gn.id, warning: null };
    if (/busch/.test(k) && gn) return { id: gn.id, warning: `"${input}" is the real-world second series; compared with the Grand National Series.` };
    const hit = all.find((s) => [s.slug, s.name, s.shortName].filter(Boolean).some((x) => x!.toLowerCase() === k));
    return hit ? { id: hit.id, warning: null } : { id: null, warning: null };
  };
}

export async function buildReport(content: string): Promise<ImportReport> {
  const { lines, errors } = parseHistorical(content);
  const [people, aliases, matchSeries] = await Promise.all([
    db.person.findMany({ select: { id: true, slug: true, firstName: true, lastName: true, suffix: true } }),
    db.personAlias.findMany({ select: { personId: true, alias: true } }),
    seriesMatcher(),
  ]);
  const bySlug = new Map(people.map((p) => [p.slug, p]));
  const byAlias = new Map<string, string[]>();
  for (const a of aliases) byAlias.set(slugify(a.alias), [...(byAlias.get(slugify(a.alias)) ?? []), a.personId]);
  const byId = new Map(people.map((p) => [p.id, p]));
  const out: PreviewLine[] = lines.map((l) => {
    const s = matchSeries(l.seriesInput);
    if (!s.id && l.seriesInput) l.errors.push(`No series "${l.seriesInput}" (use cup or gn).`);
    if (s.warning) l.warnings.push(s.warning);
    let person = bySlug.get(slugify(l.driverName)) ?? null;
    if (!person) {
      const ids = [...new Set(byAlias.get(slugify(l.driverName)) ?? [])];
      if (ids.length === 1) person = byId.get(ids[0]!) ?? null;
      else if (ids.length > 1) l.warnings.push(`"${l.driverName}" matches ${ids.length} people: left unmatched.`);
    }
    if (!person && l.driverName) l.warnings.push(`No driver "${l.driverName}" in the archive: kept unmatched, not compared until matched.`);
    return { ...l, personId: person?.id ?? null, personName: person ? [person.firstName, person.lastName, person.suffix].filter(Boolean).join(" ") : null, seriesId: s.id };
  });
  const valid = out.filter((l) => !l.errors.length);
  return {
    errors,
    lines: out,
    counts: { rows: out.length, valid: valid.length, invalid: out.length - valid.length, matched: valid.filter((l) => l.personId).length, unmatched: valid.filter((l) => !l.personId).length, unverified: valid.filter((l) => l.confidence === "UNVERIFIED" || l.confidence === "CONFLICTING").length },
  };
}

/** Step 1: store the file and its preview; valid lines wait as PENDING. */
export async function previewHistoricalImport(actor: Actor, fileName: string, content: string) {
  if (!content.trim()) throw new DomainError("The file is empty.");
  const report = await buildReport(content);
  if (!report.counts.rows) throw new DomainError(report.errors.join(" ") || "No rows to import.");
  return audited(actor, `Previewed real-life reference import "${fileName}"`, async (tx, log) => {
    const imp = await tx.historicalImport.create({ data: { fileName, content, report: JSON.parse(JSON.stringify(report)), createdById: actor.id } });
    await log.created("HistoricalImport", imp);
    // In batches: a file can hold thousands of lines.
    const rows = report.lines.filter((x) => !x.errors.length).map((l) => ({
      id: randomUUID(), importId: imp.id, personId: l.personId, driverName: l.driverName, seriesId: l.seriesId, seriesLabel: l.seriesInput, year: l.year, ...l.values,
      team: l.team, carNumber: l.carNumber, manufacturer: l.manufacturer, sourceTitle: l.sourceTitle, sourceUrl: l.sourceUrl, confidence: l.confidence,
      completeFields: l.completeFields, notes: [l.notes, ...l.warnings].filter(Boolean).join(" ") || null, lastVerifiedAt: l.lastVerifiedAt ? new Date(`${l.lastVerifiedAt}T00:00:00Z`) : null,
    }));
    for (let i = 0; i < rows.length; i += 1000) {
      const part = rows.slice(i, i + 1000);
      await tx.historicalStatLine.createMany({ data: part });
      await log.createdMany("HistoricalStatLine", part);
    }
    return imp;
  }, { reason: "Real-life reference figures: preview only, nothing published", long: true });
}

async function decide(actor: Actor, id: string, status: "APPROVED" | "REJECTED", note: string | null) {
  const imp = await db.historicalImport.findUnique({ where: { id }, include: { lines: { select: { id: true } } } });
  if (!imp) throw new DomainError("Import not found.");
  if (imp.status !== "PREVIEWED") throw new DomainError(`This import was already ${imp.status.toLowerCase()}.`);
  if (status === "APPROVED" && !imp.lines.length) throw new DomainError("No valid lines to approve.");
  return audited(actor, `${status === "APPROVED" ? "Approved" : "Rejected"} real-life reference import "${imp.fileName}"`, async (tx, log) => {
    const now = new Date();
    const pending = await tx.historicalStatLine.findMany({ where: { importId: id, status: "PENDING" } });
    const change = { status, approvedAt: status === "APPROVED" ? now : null, approvedById: status === "APPROVED" ? actor.id : null };
    await tx.historicalStatLine.updateMany({ where: { id: { in: pending.map((l) => l.id) } }, data: change });
    await log.updatedMany("HistoricalStatLine", pending.map((l) => ({ before: l, after: { ...l, ...change } })));
    const after = await tx.historicalImport.update({ where: { id }, data: { status, approvedAt: now, approvedById: actor.id } });
    await log.updated("HistoricalImport", imp, after);
    return after;
  }, { reason: note, long: true });
}

/** Step 2: approve. Approved lines with VERIFIED or SINGLE_SOURCE confidence become public references. */
export const approveHistoricalImport = (actor: Actor, id: string, note: string | null = null) => decide(actor, id, "APPROVED", note);
export const rejectHistoricalImport = (actor: Actor, id: string, note: string | null = null) => decide(actor, id, "REJECTED", note);
