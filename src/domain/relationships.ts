import "server-only";
import { z } from "zod";
import { db, type Tx } from "@/lib/db";
import { displayName } from "@/lib/format";
import { DomainError } from "@/lib/validation/form";
import { universeOf } from "@/editorial/analyze";
import { RELATIONSHIP_LABEL } from "@/simulation/relationships";
import { audited, type Actor } from "./audit";

/**
 * Driver relationships and rivalries (Simulation Center). A relationship
 * between real people is never assumed: it is either supported by research
 * (basis RESEARCHED, at least one attached reference) or explicitly approved
 * as an alternate-history development (basis ALTERNATE_HISTORY, with an
 * approval note). Proposals have no effect on simulations until approved.
 */

const TYPES = ["RIVALRY", "RESPECTFUL_RIVALRY", "PERSONAL_FEUD", "TEAMMATES", "FORMER_TEAMMATES", "FRIENDS", "MENTORSHIP", "PROFESSIONAL_RESPECT", "COMPETITIVE_TENSION", "OTHER"] as const;
const scale = z.number().int().min(1, "1–100").max(100, "1–100").nullable();

export const relationshipInputSchema = z
  .object({
    driverAId: z.string().min(1, "Choose a driver"),
    driverBId: z.string().min(1, "Choose a driver"),
    type: z.enum(TYPES),
    customType: z.string().max(100).nullable(),
    mutual: z.boolean(),
    intensity: scale,
    respect: scale,
    tension: scale,
    startYear: z.number().int().min(1948),
    endYear: z.number().int().nullable(),
    basis: z.enum(["RESEARCHED", "ALTERNATE_HISTORY"]),
    notes: z.string().max(8000).nullable(),
    storylineId: z.string().nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.driverAId === v.driverBId) ctx.addIssue({ code: "custom", path: ["driverBId"], message: "Choose two different drivers" });
    if (v.endYear != null && v.endYear < v.startYear) ctx.addIssue({ code: "custom", path: ["endYear"], message: "Ends before it begins" });
    if (v.type === "OTHER" && !v.customType) ctx.addIssue({ code: "custom", path: ["customType"], message: "Name the relationship" });
  });
export type RelationshipInput = z.infer<typeof relationshipInputSchema>;

export const relationshipEventSchema = z.object({
  year: z.number().int().min(1948),
  title: z.string().min(1, "Required").max(300),
  description: z.string().max(4000).nullable(),
  tensionDelta: z.number().int().min(-50).max(50),
  respectDelta: z.number().int().min(-50).max(50),
  basis: z.enum(["RESEARCHED", "ALTERNATE_HISTORY"]),
  raceId: z.string().nullable(),
});
export type RelationshipEventInput = z.infer<typeof relationshipEventSchema>;

async function checkInput(tx: Tx, input: RelationshipInput) {
  const parsed = relationshipInputSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (fieldErrors[i.path.join(".")] ??= []).push(i.message);
    throw new DomainError("Please correct the highlighted fields.", fieldErrors);
  }
  const u = await universeOf(tx);
  for (const y of [input.startYear, input.endYear]) {
    if (y != null && y > u.currentYear) throw new DomainError(`The universe stands at ${u.currentYear}; a relationship cannot be dated ${y}.`, { startYear: ["After the universe date"] });
  }
  const people = await tx.person.findMany({ where: { id: { in: [input.driverAId, input.driverBId] } }, select: { id: true, firstName: true, lastName: true, suffix: true } });
  if (people.length !== 2) throw new DomainError("Both drivers must exist in the register.");
  const a = people.find((p) => p.id === input.driverAId)!;
  const b = people.find((p) => p.id === input.driverBId)!;
  return `${displayName(a)} – ${displayName(b)}`;
}

export async function createRelationship(actor: Actor, input: RelationshipInput) {
  return audited(actor, "Proposed driver relationship", async (tx, log) => {
    const label = await checkInput(tx, input);
    const row = await tx.driverRelationship.create({ data: { ...input, status: "PROPOSED", decision: "PROPOSED" } });
    await log.created("DriverRelationship", row);
    await tx.changeSet.update({ where: { id: log.changeSetId }, data: { summary: `Proposed relationship: ${label} (${RELATIONSHIP_LABEL[input.type]})` } });
    return row;
  });
}

export async function updateRelationship(actor: Actor, id: string, input: RelationshipInput, reason?: string | null) {
  return audited(
    actor,
    "Updated driver relationship",
    async (tx, log) => {
      await checkInput(tx, input);
      const before = await tx.driverRelationship.findUniqueOrThrow({ where: { id } });
      if (before.decision === "APPROVED" && !reason) throw new DomainError("This relationship is approved. Give a reason for the change.");
      const ev = await tx.driverRelationshipEvent.findFirst({ where: { relationshipId: id, OR: [{ year: { lt: input.startYear } }, ...(input.endYear != null ? [{ year: { gt: input.endYear } }] : [])] } });
      if (ev) throw new DomainError(`An event in ${ev.year} falls outside the new span. Move or remove it first.`);
      const after = await tx.driverRelationship.update({ where: { id }, data: input });
      await log.updated("DriverRelationship", before, after);
      return after;
    },
    { reason },
  );
}

/**
 * Approve or reject. Approval needs supporting research for a researched
 * relationship, and a note for an alternate-history one. Uses a conditional
 * update so a double click cannot decide twice.
 */
export async function decideRelationship(actor: Actor, id: string, decision: "APPROVED" | "REJECTED", note: string | null) {
  return audited(
    actor,
    `${decision === "APPROVED" ? "Approved" : "Rejected"} driver relationship`,
    async (tx, log) => {
      const before = await tx.driverRelationship.findUniqueOrThrow({ where: { id }, include: { research: { select: { confidence: true } } } });
      if (before.decision !== "PROPOSED") throw new DomainError(`This relationship has already been ${before.decision.toLowerCase()}.`);
      if (decision === "REJECTED" && !note) throw new DomainError("Give a reason for rejecting it.");
      if (decision === "APPROVED") {
        if (before.basis === "RESEARCHED" && !before.research.some((r) => r.confidence !== "ALTERNATE_HISTORY" && r.confidence !== "UNVERIFIED")) {
          throw new DomainError(
            "A relationship between real people needs supporting research before approval: attach a source (verified, single-source or conflicting). Otherwise mark it as an alternate-history development and approve it as such.",
          );
        }
        if (before.basis === "ALTERNATE_HISTORY" && !note) throw new DomainError("An alternate-history relationship needs an approval note saying why it belongs in the universe.");
      }
      const { research: _r, ...prev } = before;
      const changed = await tx.driverRelationship.updateMany({
        where: { id, decision: "PROPOSED" },
        data: {
          decision,
          decisionNote: note,
          decidedAt: new Date(),
          decidedById: actor.id,
          status: decision === "APPROVED" ? (before.status === "PROPOSED" ? "ACTIVE" : before.status) : "REJECTED",
        },
      });
      if (changed.count !== 1) throw new DomainError("This relationship was decided by someone else a moment ago.");
      const after = await tx.driverRelationship.findUniqueOrThrow({ where: { id } });
      await log.updated("DriverRelationship", prev, after);
      return after;
    },
    { reason: note },
  );
}

/**
 * Decide several proposed relationships at once. Each goes through
 * decideRelationship on its own (its own checks and ChangeSet); ones that
 * cannot be decided are reported and the rest stay decided.
 */
export async function decideRelationships(actor: Actor, ids: string[], decision: "APPROVED" | "REJECTED", note: string | null) {
  const unique = [...new Set(ids)];
  if (!unique.length) throw new DomainError("Select at least one relationship.");
  if (unique.length > 300) throw new DomainError("Select at most 300 relationships at a time.");
  if (decision === "REJECTED" && !note) throw new DomainError("Give a reason for rejecting them.");
  if (decision === "APPROVED" && !note && (await db.driverRelationship.count({ where: { id: { in: unique }, basis: "ALTERNATE_HISTORY" } }))) {
    throw new DomainError("Add an approval note: alternate-history relationships need one saying why they belong in the universe. Nothing was changed.");
  }
  const done: string[] = [];
  const failed: { id: string; title: string; message: string }[] = [];
  for (const id of unique) {
    try {
      await decideRelationship(actor, id, decision, note);
      done.push(id);
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      const r = await db.driverRelationship.findUnique({ where: { id }, select: { driverA: { select: { firstName: true, lastName: true, suffix: true } }, driverB: { select: { firstName: true, lastName: true, suffix: true } } } });
      failed.push({ id, title: r ? `${displayName(r.driverA)} – ${displayName(r.driverB)}` : id, message: e.message });
    }
  }
  return { done, failed };
}

/** Active, dormant or resolved — only for an approved relationship, with a reason. */
export async function setRelationshipStatus(actor: Actor, id: string, status: "ACTIVE" | "DORMANT" | "RESOLVED", reason: string | null) {
  if (!reason) throw new DomainError("Give a reason for the change of status.");
  return audited(
    actor,
    `Relationship marked ${status.toLowerCase()}`,
    async (tx, log) => {
      const before = await tx.driverRelationship.findUniqueOrThrow({ where: { id } });
      if (before.decision !== "APPROVED") throw new DomainError("Only an approved relationship has an active, dormant or resolved status.");
      if (before.status === status) throw new DomainError(`It is already ${status.toLowerCase()}.`);
      const after = await tx.driverRelationship.update({ where: { id }, data: { status } });
      await log.updated("DriverRelationship", before, after);
      return after;
    },
    { reason },
  );
}

export async function addRelationshipEvent(actor: Actor, relationshipId: string, input: RelationshipEventInput) {
  const p = relationshipEventSchema.safeParse(input);
  if (!p.success) throw new DomainError(p.error.issues.map((i) => i.message).join(" "));
  return audited(actor, `Relationship event ${input.year}: ${input.title}`, async (tx, log) => {
    const rel = await tx.driverRelationship.findUniqueOrThrow({ where: { id: relationshipId } });
    if (rel.decision === "REJECTED") throw new DomainError("This relationship was rejected.");
    if (input.year < rel.startYear || (rel.endYear != null && input.year > rel.endYear)) throw new DomainError(`The relationship runs ${rel.startYear}–${rel.endYear ?? "open"}; ${input.year} is outside it.`);
    const u = await universeOf(tx);
    if (input.year > u.currentYear) throw new DomainError(`The universe stands at ${u.currentYear}.`);
    if (input.basis === "RESEARCHED" && !input.raceId && !input.description) throw new DomainError("A researched event cites the race or describes the source that documents it.");
    const row = await tx.driverRelationshipEvent.create({ data: { relationshipId, ...input } });
    await log.created("DriverRelationshipEvent", row);
    return row;
  });
}

export async function deleteRelationshipEvent(actor: Actor, id: string) {
  return audited(actor, "Removed a relationship event", async (tx, log) => {
    const before = await tx.driverRelationshipEvent.findUniqueOrThrow({ where: { id } });
    if (before.consequenceId) throw new DomainError("This event was created by an approved consequence; it stays in the record.");
    await tx.driverRelationshipEvent.delete({ where: { id } });
    await log.deleted("DriverRelationshipEvent", before);
  });
}

export const relationshipLabel = async (id: string) => {
  const r = await db.driverRelationship.findUnique({ where: { id }, include: { driverA: true, driverB: true } });
  return r ? `${displayName(r.driverA)} – ${displayName(r.driverB)}` : null;
};
