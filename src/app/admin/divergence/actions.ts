"use server";

import { revalidatePath } from "next/cache";
import { addDivergenceLink, decideDivergence, decideDivergences, flagDivergenceImpact, removeDivergenceLink } from "@/domain/canon";
import { requireAdmin } from "@/lib/auth/guard";
import { createDivergence, deleteDivergence, updateDivergence } from "@/domain/divergence";
import { decisionSchema, linkSchema } from "@/lib/validation/canon";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { divergenceSchema } from "@/lib/validation/entities";
import { DomainError, zodErrorState, type ActionState } from "@/lib/validation/form";

export async function createDivergenceAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, divergenceSchema, async (d, actor) => `/admin/divergence/${(await createDivergence(actor, d)).id}?saved=1`);
}
export async function updateDivergenceAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, divergenceSchema, async (d, actor, reason) => {
    await updateDivergence(actor, id, d, reason);
    return `/admin/divergence/${id}?saved=${Date.now().toString(36)}`;
  });
}
export async function deleteDivergenceAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteDivergence(actor, id);
    return "/admin/divergence";
  });
}

export async function decideDivergenceAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, decisionSchema, async (d, actor) => {
    await decideDivergence(actor, id, d);
    return `/admin/divergence/${id}?saved=${Date.now().toString(36)}`;
  });
}
/** Decide the entries ticked on the ledger. */
export async function bulkDecideDivergencesAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  const ids = fd.getAll("ids").map(String).filter(Boolean);
  const parsed = decisionSchema.safeParse({ decision: fd.get("action"), decisionNote: fd.get("note") ?? "" });
  if (!parsed.success) return zodErrorState(parsed.error, fd);
  return handleCommand(async (actor) => {
    const { done, failed } = await decideDivergences(actor, ids, parsed.data);
    revalidatePath("/admin/divergence");
    const verb = parsed.data.decision === "APPROVED" ? "Approved" : "Rejected";
    const n = (k: number) => `${k} entr${k === 1 ? "y" : "ies"}`;
    if (failed.length) {
      throw new DomainError(`${done.length ? `${verb} ${n(done.length)}. ` : ""}${n(failed.length)} could not be decided:\n${failed.map((f) => `• ${f.title}: ${f.message}`).join("\n")}`);
    }
    return `/admin/divergence?decision=PROPOSED&bulk=${encodeURIComponent(`${verb} ${n(done.length)}.`)}`;
  });
}
export async function addDivergenceLinkAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, linkSchema, async (d, actor) => {
    await addDivergenceLink(actor, id, d.ref);
    return `/admin/divergence/${id}?saved=${Date.now().toString(36)}#links`;
  });
}
export async function removeDivergenceLinkAction(id: string, linkId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await removeDivergenceLink(actor, linkId);
    return `/admin/divergence/${id}?saved=${Date.now().toString(36)}#links`;
  });
}
export async function flagDivergenceImpactAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await flagDivergenceImpact(actor, id);
    return `/admin/divergence/${id}?saved=${Date.now().toString(36)}#impact`;
  });
}
