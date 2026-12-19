import "server-only";
import type { Tx } from "@/lib/db";
import { slugify } from "@/lib/slug";
import { DomainError } from "@/lib/validation/form";
import { audited, type Actor, type EntityType } from "./audit";

/**
 * Generic audited create/update/delete for rows that have no special rules.
 * Entity services with business rules call `audited` directly.
 */

type Delegate = {
  create(args: { data: unknown }): Promise<{ id: string }>;
  update(args: { where: { id: string }; data: unknown }): Promise<{ id: string }>;
  delete(args: { where: { id: string } }): Promise<{ id: string }>;
  findUnique(args: { where: Record<string, unknown> }): Promise<({ id: string } & Record<string, unknown>) | null>;
  findFirst(args: { where: Record<string, unknown>; select?: Record<string, boolean> }): Promise<{ id: string } | null>;
};

export type ModelKey =
  | "series"
  | "seriesName"
  | "season"
  | "pointsSystem"
  | "track"
  | "trackName"
  | "trackLayout"
  | "race"
  | "person"
  | "personAlias"
  | "personTimelineEvent"
  | "team"
  | "teamName"
  | "teamOwnership"
  | "manufacturer"
  | "carModel"
  | "divergenceNote"
  | "contentDocument"
  | "mediaAsset"
  | "timelineEvent"
  | "featureSlot"
  | "seasonPlan"
  | "seasonPlanItem"
  | "divergenceLink"
  | "continuityException"
  | "researchReference"
  | "storyline"
  | "storylineLink"
  | "storylineBeat";

export function delegate(tx: Tx, model: ModelKey): Delegate {
  return (tx as unknown as Record<ModelKey, Delegate>)[model];
}

export async function createRow<T extends { id: string }>(
  actor: Actor,
  type: EntityType,
  model: ModelKey,
  data: Record<string, unknown>,
  summary: string,
): Promise<T> {
  return audited(actor, summary, async (tx, log) => {
    const row = await delegate(tx, model).create({ data });
    await log.created(type, row);
    return row as T;
  });
}

export async function updateRow<T extends { id: string }>(
  actor: Actor,
  type: EntityType,
  model: ModelKey,
  id: string,
  data: Record<string, unknown>,
  summary: string,
  reason?: string | null,
): Promise<T> {
  return audited(
    actor,
    summary,
    async (tx, log) => {
      const d = delegate(tx, model);
      const before = await d.findUnique({ where: { id } });
      if (!before) throw new DomainError("The record no longer exists.");
      const after = await d.update({ where: { id }, data });
      await log.updated(type, before, after);
      return after as T;
    },
    { reason },
  );
}

export async function deleteRow(actor: Actor, type: EntityType, model: ModelKey, id: string, summary: string): Promise<void> {
  await audited(actor, summary, async (tx, log) => {
    const d = delegate(tx, model);
    const before = await d.findUnique({ where: { id } });
    if (!before) throw new DomainError("The record no longer exists.");
    await d.delete({ where: { id } });
    await log.deleted(type, before);
  });
}

/**
 * Choose a slug: the explicit one if given (must be free), otherwise one
 * derived from `source`, with -2, -3… appended until unique.
 */
export async function resolveSlug(
  tx: Tx,
  model: ModelKey,
  explicit: string | null,
  source: string,
  excludeId?: string,
  scope: Record<string, unknown> = {},
): Promise<string> {
  const d = delegate(tx, model);
  const taken = async (slug: string) => {
    const hit = await d.findFirst({ where: { ...scope, slug, ...(excludeId ? { NOT: { id: excludeId } } : {}) }, select: { id: true } });
    return hit !== null;
  };
  if (explicit) {
    if (await taken(explicit)) throw new DomainError("That URL slug is already in use.", { slug: ["Already in use"] });
    return explicit;
  }
  const base = slugify(source) || "item";
  let candidate = base;
  for (let i = 2; await taken(candidate); i++) candidate = `${base}-${i}`;
  return candidate;
}

/** Keep old public URLs working after a slug change. */
export async function rememberOldSlug(tx: Tx, entityType: EntityType, entityId: string, oldSlug: string, newSlug: string) {
  if (oldSlug === newSlug) return;
  await tx.slugRedirect.deleteMany({ where: { entityType, oldSlug: newSlug } });
  await tx.slugRedirect.upsert({
    where: { entityType_oldSlug: { entityType, oldSlug } },
    create: { entityType, oldSlug, entityId },
    update: { entityId },
  });
}
