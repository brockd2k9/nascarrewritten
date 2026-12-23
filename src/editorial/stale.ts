import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { Db, Tx } from "@/lib/db";
import { analyzeDocument, diffFacts, universeOf, type FactSnapshot } from "./analyze";
import { loadSharedFacts, type DocInput } from "./fact-context";
import { sectionsOf } from "./sections";

type Client = Db | Tx;

const DOC_INCLUDE = { relations: true } as const;
type DocRow = Prisma.ContentDocumentGetPayload<{ include: typeof DOC_INCLUDE }>;

export function toDocInput(doc: DocRow, rev: { body: string; sections: unknown }): DocInput {
  return {
    id: doc.id,
    kind: doc.kind,
    title: doc.title,
    subtitle: doc.subtitle,
    sections: sectionsOf(doc.kind, rev),
    date: doc.inUniverseDate,
    raceId: doc.raceId,
    seasonId: doc.seasonId,
    personId: doc.personId,
    teamId: doc.teamId,
    trackId: doc.trackId,
    manufacturerId: doc.manufacturerId,
    relations: doc.relations,
  };
}

/** The document with the text of a given revision (default: the published one). */
export async function loadDocInput(client: Client, documentId: string, revisionId?: string): Promise<DocInput | null> {
  const doc = await client.contentDocument.findUnique({ where: { id: documentId }, include: DOC_INCLUDE });
  const revId = revisionId ?? doc?.publishedRevisionId;
  if (!doc || !revId) return null;
  const rev = await client.contentRevision.findUnique({ where: { id: revId }, select: { body: true, sections: true } });
  return rev ? toDocInput(doc, rev) : null;
}

/** Entities touched by a change set, as dependency keys ("race:<id>", "season:<id>", …). */
export async function changedDeps(client: Client, changeSetId: string): Promise<Set<string>> {
  const recs = await client.changeRecord.findMany({ where: { changeSetId }, select: { entityType: true, entityId: true, before: true, after: true } });
  const out = new Set<string>();
  const raceIds = new Set<string>();
  const pointsSystems = new Set<string>();
  for (const r of recs) {
    const rows = [r.before, r.after].filter((x): x is Prisma.JsonObject => !!x && typeof x === "object" && !Array.isArray(x));
    const get = (k: string) => rows.map((x) => x[k]).filter((v): v is string => typeof v === "string");
    switch (r.entityType) {
      case "Race":
        raceIds.add(r.entityId);
        for (const s of get("seasonId")) out.add(`season:${s}`);
        for (const t of get("trackId")) out.add(`track:${t}`);
        break;
      case "RaceEntry":
        for (const id of get("raceId")) raceIds.add(id);
        for (const id of get("driverId")) out.add(`person:${id}`);
        for (const id of get("teamId")) out.add(`team:${id}`);
        for (const id of get("manufacturerId")) out.add(`manufacturer:${id}`);
        break;
      case "Caution":
      case "RedFlag":
      case "LeadSegment":
      case "WeatherDelay":
      case "RaceDataStatus":
        for (const id of get("raceId")) raceIds.add(id);
        break;
      case "ReliefDriver":
        for (const id of get("personId")) out.add(`person:${id}`);
        break;
      case "PointsAdjustment":
        for (const s of get("seasonId")) out.add(`season:${s}`);
        for (const id of get("personId")) out.add(`person:${id}`);
        for (const id of get("raceId")) raceIds.add(id);
        break;
      case "Season":
        out.add(`season:${r.entityId}`);
        break;
      case "PointsSystem":
        pointsSystems.add(r.entityId);
        break;
      case "Person":
        out.add(`person:${r.entityId}`);
        break;
      case "Team":
        out.add(`team:${r.entityId}`);
        break;
      case "Track":
      case "TrackLayout":
        out.add(`track:${r.entityType === "Track" ? r.entityId : (get("trackId")[0] ?? r.entityId)}`);
        break;
      case "Manufacturer":
        out.add(`manufacturer:${r.entityId}`);
        break;
    }
  }
  if (raceIds.size) {
    const races = await client.race.findMany({ where: { id: { in: [...raceIds] } }, select: { id: true, seasonId: true, trackId: true } });
    for (const r of races) out.add(`race:${r.id}`).add(`season:${r.seasonId}`).add(`track:${r.trackId}`);
    for (const id of raceIds) out.add(`race:${id}`);
    const people = await client.raceEntry.findMany({ where: { raceId: { in: [...raceIds] } }, select: { driverId: true, teamId: true }, distinct: ["driverId", "teamId"] });
    for (const p of people) {
      if (p.driverId) out.add(`person:${p.driverId}`);
      if (p.teamId) out.add(`team:${p.teamId}`);
    }
  }
  if (pointsSystems.size) {
    const seasons = await client.season.findMany({ where: { OR: [{ driverPointsSystemId: { in: [...pointsSystems] } }, { ownerPointsSystemId: { in: [...pointsSystems] } }] }, select: { id: true } });
    for (const s of seasons) out.add(`season:${s.id}`);
  }
  return out;
}

export interface StaleResult {
  checked: number;
  flagged: { documentId: string; title: string; changes: ReturnType<typeof diffFacts> }[];
}

/**
 * Compare published documents with the facts they were published against.
 * With a change set, only documents depending on what it touched are checked;
 * without, every published document is. A document whose facts changed is
 * marked needsReview and gets a ContentReviewFlag listing each change. The
 * stored baseline is kept until an editor marks the document reviewed.
 */
export async function flagStaleContent(client: Client, opts: { changeSetId?: string | null; /** Documents checked at once: only outside a transaction, which has a single connection. */ concurrency?: number } = {}): Promise<StaleResult> {
  const published = await client.contentDocument.findMany({
    where: { publishedRevisionId: { not: null }, factSnapshot: { not: Prisma.DbNull } },
    select: { id: true, factSnapshot: true },
  });
  if (!published.length) return { checked: 0, flagged: [] };
  let candidates = published;
  if (opts.changeSetId) {
    const changed = await changedDeps(client, opts.changeSetId);
    if (!changed.size) return { checked: 0, flagged: [] };
    candidates = published.filter((d) => ((d.factSnapshot as unknown as FactSnapshot).deps ?? []).some((k) => changed.has(k)));
  }
  const u = await universeOf(client);
  const shared = await loadSharedFacts(client);
  const result: StaleResult = { checked: 0, flagged: [] };
  const check = async (c: (typeof candidates)[number]) => {
    const input = await loadDocInput(client, c.id);
    if (!input) return;
    result.checked++;
    const base = c.factSnapshot as unknown as FactSnapshot;
    const now = await analyzeDocument(client, input, u, shared);
    const changes = diffFacts(base.facts ?? {}, now.snapshot.facts);
    if (!changes.length) return;
    const last = await client.contentReviewFlag.findFirst({ where: { documentId: c.id, resolvedAt: null }, orderBy: { createdAt: "desc" } });
    if (last && JSON.stringify(last.details) === JSON.stringify(changes)) return;
    const reason = changes.map((ch) => `${ch.label}: ${ch.before ?? "unknown"} → ${ch.after ?? "unknown"}`).join("; ");
    await client.contentReviewFlag.create({ data: { documentId: c.id, reason: reason.slice(0, 2000), details: changes as unknown as Prisma.InputJsonValue, changeSetId: opts.changeSetId ?? null } });
    await client.contentDocument.update({ where: { id: c.id }, data: { needsReview: true } });
    result.flagged.push({ documentId: c.id, title: input.title, changes });
  };
  const width = Math.max(1, opts.concurrency ?? 1);
  for (let i = 0; i < candidates.length; i += width) await Promise.all(candidates.slice(i, i + width).map(check));
  return result;
}

/**
 * Documents published by a change set without going through the editor
 * (imports): record the facts they depend on, and flag any that fail the
 * fact check so an editor reviews them.
 */
export async function baselinePublishedContent(client: Client, changeSetId: string) {
  const recs = await client.changeRecord.findMany({ where: { changeSetId, entityType: "ContentDocument" }, select: { entityId: true, after: true } });
  const ids = [...new Set(recs.filter((r) => r.after && (r.after as Prisma.JsonObject).publishedRevisionId).map((r) => r.entityId))];
  const u = await universeOf(client);
  for (const id of ids) {
    const input = await loadDocInput(client, id);
    if (!input) continue;
    const a = await analyzeDocument(client, input, u);
    await client.contentDocument.update({
      where: { id },
      data: { factSnapshot: a.snapshot as unknown as Prisma.InputJsonValue, factCheckedAt: new Date(), needsReview: a.check.errors > 0 },
    });
    if (a.check.errors) {
      const errors = a.check.issues.filter((i) => i.level === "error");
      await client.contentReviewFlag.create({
        data: {
          documentId: id,
          changeSetId,
          reason: `Imported text failed the fact check: ${errors.map((e) => e.message).join("; ")}`.slice(0, 2000),
          details: errors.map((e) => ({ key: e.code, label: e.message, before: null, after: null })) as unknown as Prisma.InputJsonValue,
        },
      });
    }
  }
}
