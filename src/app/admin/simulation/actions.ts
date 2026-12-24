"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { createConsequence, decideConsequence, decideConsequences, modifyConsequence } from "@/domain/consequences";
import { proposeOwnMove, restoreWithdrawnEntries, runSillySeason } from "@/domain/silly-season";
import { proposeSafetyMeasure } from "@/domain/safety";
import { addStarterSponsors, approveAllSponsors, createSponsor, decideSponsor, deleteSponsor } from "@/domain/sponsors";
import { addStarterCrewChiefs, approveAllTenures, createTenure, decideTenure, deleteTenure, updateTenure, workOutHirings } from "@/domain/crew-chiefs";
import { addStarterLinks, createPersonLink, decidePersonLink, decideRipple, deletePersonLink, scanDeathRipples } from "@/domain/ripples";
import { z } from "zod";
import { addRelationshipEvent, createRelationship, decideRelationship, decideRelationships, deleteRelationshipEvent, setRelationshipStatus, updateRelationship } from "@/domain/relationships";
import { addRating, createEra, deleteEra, deleteRating, updateEra, updateRating } from "@/domain/sim-config";
import { applyApprovedRun, archiveRun, writeRunArticles, formRunStorylines, cancelRun, createRun, decideRun, drainQueue, recoverStaleJobs, reproduceRun, rerunWithCurrentData, retryRun, submitForReview } from "@/domain/simulation";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { requireAdmin } from "@/lib/auth/guard";
import { DomainError, errorState, formToObject, zodErrorState, type ActionState } from "@/lib/validation/form";
import {
  consequenceDecisionSchema,
  consequenceEditFormSchema,
  consequenceNewFormSchema,
  eraFormSchema,
  noteSchema,
  ownMoveSchema,
  ratingFormSchema,
  relationshipDecisionSchema,
  relationshipEventFormSchema,
  relationshipFormSchema,
  relationshipStatusSchema,
  runDecisionSchema,
  sillySeasonRunSchema,
  sponsorSchema,
  tenureSchema,
  rippleDecisionSchema,
  personLinkSchema,
} from "@/lib/validation/simulation";
import type { SubjectType } from "@/simulation/attributes";
import { runConfigSchema } from "@/simulation/config";
import { redirect } from "next/navigation";

/**
 * Simulation Center server actions. Every one authorizes the administrator
 * (handleForm / handleCommand call requireAdmin) before doing anything.
 * Simulations run on the server, in the background after the response.
 */

const runPage = (id: string) => `/admin/simulation/runs/${id}?saved=${Date.now().toString(36)}`;

/** Run follow-up work (articles, storylines, the published-writing check) after the response is sent. */
const inBackground = (task: () => Promise<void>) =>
  after(async () => {
    try {
      await task();
    } catch (e) {
      console.error("Follow-up after a simulation was entered failed", e);
    }
  });

/** Process queued simulations after the response is sent (server-side, never in the browser). */
function kickQueue() {
  after(async () => {
    try {
      await drainQueue();
    } catch (e) {
      console.error("Simulation queue failed", e);
    }
  });
}

/** The race and season forms send flat fields; conditions are grouped here. */
function runConfigFrom(fd: FormData) {
  const o = formToObject(fd);
  const conditions = { temperatureF: o.cond_temperatureF, precipitation: o.cond_precipitation, trackCondition: o.cond_trackCondition, visibility: o.cond_visibility, wind: o.cond_wind };
  return runConfigSchema.safeParse({ ...o, conditions });
}

export async function startSimulationAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireAdmin();
  const parsed = runConfigFrom(fd);
  if (!parsed.success) return zodErrorState(parsed.error, fd);
  let id: string;
  try {
    id = (await createRun({ id: user.id }, parsed.data)).id;
  } catch (e) {
    if (e instanceof DomainError) return errorState(e.message, fd, e.fieldErrors);
    console.error(e);
    return errorState("The simulation could not be queued. Nothing was changed.", fd);
  }
  kickQueue();
  redirect(runPage(id));
}

export async function processQueueAction(_p: ActionState, _fd: FormData) {
  return handleCommand(async () => {
    kickQueue();
    return `/admin/simulation/runs?queued=${Date.now().toString(36)}`;
  });
}

export async function recoverStaleAction(_p: ActionState, _fd: FormData) {
  return handleCommand(async () => {
    const n = await recoverStaleJobs();
    return `/admin/simulation/settings?recovered=${n}`;
  });
}

export async function cancelRunAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await cancelRun(actor, id);
    return runPage(id);
  });
}
export async function retryRunAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await retryRun(actor, id);
    kickQueue();
    return runPage(id);
  });
}
export async function submitRunAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await submitForReview(actor, id);
    return runPage(id);
  });
}
export async function decideRunAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, runDecisionSchema, async (d, actor) => {
    await decideRun(actor, id, d.decision, d.note, { confirmDeaths: d.confirmDeaths, later: inBackground });
    return runPage(id);
  });
}
export async function applyRunAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await applyApprovedRun(actor, id, inBackground);
    return runPage(id);
  });
}
export async function writeArticlesAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await writeRunArticles(actor, id);
    return runPage(id);
  });
}
export async function formStorylinesAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await formRunStorylines(actor, id);
    return runPage(id);
  });
}
export async function archiveRunAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, noteSchema, async (d, actor) => {
    await archiveRun(actor, id, d.note);
    return runPage(id);
  });
}
export async function reproduceRunAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    const r = await reproduceRun(actor, id);
    kickQueue();
    return runPage(r.id);
  });
}
export async function rerunAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    const r = await rerunWithCurrentData(actor, id);
    kickQueue();
    return runPage(r.id);
  });
}

// ───────────── Ratings and eras ─────────────

const SUBJECT_SEGMENT: Record<SubjectType, string> = { DRIVER: "driver", TEAM: "team", MANUFACTURER: "manufacturer", TRACK_LAYOUT: "track" };
const ratingsPage = (type: SubjectType, id: string) => `/admin/simulation/ratings/${SUBJECT_SEGMENT[type]}/${id}?saved=${Date.now().toString(36)}`;

export async function addRatingAction(type: SubjectType, subjectId: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, ratingFormSchema, async (d, actor) => {
    const { seriesId, ...rating } = d;
    await addRating(actor, type, subjectId, rating, seriesId ?? "");
    return ratingsPage(type, subjectId);
  });
}
export async function updateRatingAction(type: SubjectType, subjectId: string, id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, ratingFormSchema, async ({ seriesId: _kept, ...d }, actor, reason) => {
    await updateRating(actor, id, d, reason);
    return ratingsPage(type, subjectId);
  });
}
export async function deleteRatingAction(type: SubjectType, subjectId: string, id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteRating(actor, id);
    return ratingsPage(type, subjectId);
  });
}

export async function createEraAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, eraFormSchema, async (d, actor) => `/admin/simulation/eras/${(await createEra(actor, d)).id}?saved=1`);
}
export async function updateEraAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, eraFormSchema, async (d, actor, reason) => {
    await updateEra(actor, id, d, reason);
    return `/admin/simulation/eras/${id}?saved=${Date.now().toString(36)}`;
  });
}
export async function deleteEraAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteEra(actor, id);
    return "/admin/simulation/eras";
  });
}

// ───────────── Relationships ─────────────

const relPage = (id: string, hash = "") => `/admin/simulation/relationships/${id}?saved=${Date.now().toString(36)}${hash}`;

export async function createRelationshipAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, relationshipFormSchema, async (d, actor) => relPage((await createRelationship(actor, d)).id));
}
export async function updateRelationshipAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, relationshipFormSchema, async (d, actor, reason) => {
    await updateRelationship(actor, id, d, reason);
    return relPage(id);
  });
}
export async function decideRelationshipAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, relationshipDecisionSchema, async (d, actor) => {
    await decideRelationship(actor, id, d.decision, d.note);
    return relPage(id);
  });
}
/** Decide the relationships ticked on the list. */
export async function bulkDecideRelationshipsAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  const ids = fd.getAll("ids").map(String).filter(Boolean);
  const parsed = relationshipDecisionSchema.safeParse({ decision: fd.get("action"), note: fd.get("note") ?? "" });
  if (!parsed.success) return zodErrorState(parsed.error, fd);
  return handleCommand(async (actor) => {
    const { done, failed } = await decideRelationships(actor, ids, parsed.data.decision, parsed.data.note);
    revalidatePath("/admin/simulation/relationships");
    const verb = parsed.data.decision === "APPROVED" ? "Approved" : "Rejected";
    const n = (k: number) => `${k} relationship${k === 1 ? "" : "s"}`;
    if (failed.length) {
      throw new DomainError(`${done.length ? `${verb} ${n(done.length)}. ` : ""}${n(failed.length)} could not be decided:\n${failed.map((f) => `• ${f.title}: ${f.message}`).join("\n")}`);
    }
    return `/admin/simulation/relationships?decision=PROPOSED&bulk=${encodeURIComponent(`${verb} ${n(done.length)}.`)}`;
  });
}
export async function setRelationshipStatusAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, relationshipStatusSchema, async (d, actor) => {
    await setRelationshipStatus(actor, id, d.status, d.reason);
    return relPage(id);
  });
}
export async function addRelationshipEventAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, relationshipEventFormSchema, async (d, actor) => {
    await addRelationshipEvent(actor, id, d);
    return relPage(id, "#events");
  });
}
export async function deleteRelationshipEventAction(id: string, eventId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteRelationshipEvent(actor, eventId);
    return relPage(id, "#events");
  });
}

// ───────────── Consequences ─────────────

const conPage = (id: string) => `/admin/simulation/consequences/${id}?saved=${Date.now().toString(36)}`;

export async function createConsequenceAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, consequenceNewFormSchema, async (d, actor) => conPage((await createConsequence(actor, d)).id));
}
export async function modifyConsequenceAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, consequenceEditFormSchema, async (d, actor, reason) => {
    await modifyConsequence(actor, id, d, reason);
    return conPage(id);
  });
}
export async function decideConsequenceAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, consequenceDecisionSchema, async (d, actor) => {
    await decideConsequence(actor, id, d.action, d.note);
    return conPage(id);
  });
}

const BULK_DONE: Record<string, string> = { APPROVE: "Approved", REJECT: "Rejected", DEFER: "Deferred", REQUEST_RESEARCH: "Research requested for" };

/** Decide the proposals ticked on the review list. */
export async function bulkDecideConsequencesAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  const ids = fd.getAll("ids").map(String).filter(Boolean);
  const parsed = consequenceDecisionSchema.safeParse({ action: fd.get("action"), note: fd.get("note") ?? "" });
  if (!parsed.success) return zodErrorState(parsed.error, fd);
  return handleCommand(async (actor) => {
    const { done, failed } = await decideConsequences(actor, ids, parsed.data.action, parsed.data.note);
    revalidatePath("/admin/simulation/consequences");
    const n = (k: number) => `${k} proposal${k === 1 ? "" : "s"}`;
    if (failed.length) {
      const lines = failed.map((f) => `• ${f.title}: ${f.message}`).join("\n");
      throw new DomainError(`${done.length ? `${BULK_DONE[parsed.data.action]} ${n(done.length)}. ` : ""}${n(failed.length)} could not be ${done.length ? "decided" : "decided; nothing was changed for them"}:\n${lines}`);
    }
    return `/admin/simulation/consequences?bulk=${encodeURIComponent(`${BULK_DONE[parsed.data.action]} ${n(done.length)}.`)}`;
  });
}

// ───────────── Silly season ─────────────

const sillyPage = (year: number, note: string) => `/admin/simulation/silly-season?year=${year}&${note}&saved=${Date.now().toString(36)}`;

export async function runSillySeasonAction(year: number, _p: ActionState, fd: FormData) {
  return handleForm(fd, sillySeasonRunSchema, async (d, actor) => sillyPage(year, `suggested=${await runSillySeason(actor, year, d.seed)}`));
}
export async function ownMoveAction(year: number, _p: ActionState, fd: FormData) {
  return handleForm(fd, ownMoveSchema, async (d, actor) => {
    await proposeOwnMove(actor, { ...d, season: year + 1 });
    return sillyPage(year, "added=1");
  });
}
export async function decideMoveAction(year: number, id: string, action: "APPROVE" | "REJECT", _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await decideConsequence(actor, id, action, action === "REJECT" ? "Rejected on the Silly Season page." : null);
    return sillyPage(year, "decided=1");
  });
}

/** Decide the Silly Season moves ticked on the list, in the order shown. */
export async function bulkDecideMovesAction(year: number, _p: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  const ids = fd.getAll("ids").map(String).filter(Boolean);
  const parsed = consequenceDecisionSchema.safeParse({ action: fd.get("action"), note: fd.get("note") ?? "" });
  if (!parsed.success) return zodErrorState(parsed.error, fd);
  if (parsed.data.action !== "APPROVE" && parsed.data.action !== "REJECT") return { ok: false, message: "Choose Approve or Reject." };
  const action = parsed.data.action;
  return handleCommand(async (actor) => {
    const { done, failed } = await decideConsequences(actor, ids, action, parsed.data.note ?? (action === "REJECT" ? "Rejected on the Silly Season page." : null));
    revalidatePath("/admin/simulation/silly-season");
    const n = (k: number) => `${k} move${k === 1 ? "" : "s"}`;
    if (failed.length) {
      throw new DomainError(`${done.length ? `${BULK_DONE[action]} ${n(done.length)}. ` : ""}${n(failed.length)} could not be decided:\n${failed.map((f) => `• ${f.title}: ${f.message}`).join("\n")}`);
    }
    return sillyPage(year, `bulk=${encodeURIComponent(`${BULK_DONE[action]} ${n(done.length)}.`)}`);
  });
}

const safetyProposalSchema = z.object({ key: z.string().min(1), year: z.coerce.number().int().min(1949).max(2200), reason: z.string().trim().min(1, "Required").max(4000) });
export async function proposeSafetyAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, safetyProposalSchema, async (d, actor) => {
    await proposeSafetyMeasure(actor, d.key, d.year, d.reason);
    return "/admin/simulation/safety?saved=1";
  });
}

const CHIEFS = "/admin/simulation/crew-chiefs";
export async function createTenureAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, tenureSchema, async (d, actor) => {
    await createTenure(actor, d);
    return `${CHIEFS}?saved=1`;
  });
}
export async function updateTenureAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, tenureSchema, async (d, actor) => {
    await updateTenure(actor, id, d);
    return `${CHIEFS}?saved=1`;
  });
}
export async function addStarterCrewChiefsAction(_p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await addStarterCrewChiefs(actor);
    return CHIEFS;
  });
}
export async function workOutHiringsAction(_p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await workOutHirings(actor);
    return `${CHIEFS}?saved=1`;
  });
}
export async function approveAllTenuresAction(_p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await approveAllTenures(actor);
    return CHIEFS;
  });
}
export async function decideTenureAction(id: string, status: "APPROVED" | "REJECTED" | "PROPOSED", _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await decideTenure(actor, id, status);
    return CHIEFS;
  });
}
export async function deleteTenureAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteTenure(actor, id);
    return CHIEFS;
  });
}

const SPONSORS = "/admin/simulation/sponsors";
export async function createSponsorAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, sponsorSchema, async (d, actor) => {
    await createSponsor(actor, d);
    return `${SPONSORS}?saved=1`;
  });
}
export async function addStarterSponsorsAction(_p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await addStarterSponsors(actor);
    return SPONSORS;
  });
}
export async function restoreWithdrawnAction(year: number, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await restoreWithdrawnEntries(actor, year);
    return "/admin/simulation/season?saved=1";
  });
}
export async function approveAllSponsorsAction(_p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await approveAllSponsors(actor);
    return SPONSORS;
  });
}
export async function decideSponsorAction(id: string, status: "APPROVED" | "REJECTED" | "PROPOSED", _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await decideSponsor(actor, id, status);
    return SPONSORS;
  });
}
export async function deleteSponsorAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteSponsor(actor, id);
    return SPONSORS;
  });
}

const RIPPLES = "/admin/simulation/ripples";
export async function decideRippleAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, rippleDecisionSchema, async (d, actor) => {
    await decideRipple(actor, id, d.option, d.note);
    return `${RIPPLES}?saved=1`;
  });
}
export async function scanRipplesAction(_p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await scanDeathRipples(actor);
    return RIPPLES;
  });
}
export async function addStarterLinksAction(_p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await addStarterLinks(actor);
    return `${RIPPLES}#family`;
  });
}
export async function createPersonLinkAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, personLinkSchema, async (d, actor) => {
    await createPersonLink(actor, d);
    return `${RIPPLES}?saved=1#family`;
  });
}
export async function decidePersonLinkAction(id: string, status: "APPROVED" | "REJECTED", _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await decidePersonLink(actor, id, status);
    return `${RIPPLES}#family`;
  });
}
export async function deletePersonLinkAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deletePersonLink(actor, id);
    return `${RIPPLES}#family`;
  });
}
