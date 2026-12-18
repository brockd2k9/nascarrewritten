"use server";

import {
  addPlanItem,
  approveException,
  approveSeasonPlan,
  completeSeason,
  deletePlanItem,
  reopenSeasonCompletion,
  reopenSeasonPlan,
  revokeException,
  runContinuity,
  saveSeasonPlan,
  setPlanStandings,
} from "@/domain/canon";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { completeSeasonSchema, exceptionSchema, planItemSchema, planStandingsSchema, reasonSchema, seasonPlanSchema } from "@/lib/validation/canon";
import type { ActionState } from "@/lib/validation/form";

/** A fresh query each time, so a redirect to the page already open always re-renders (a hash-only change would not). */
const ws = (year: number, hash = "") => `/admin/canon/${year}?saved=${Date.now().toString(36)}${hash}`;

/** Only same-site admin paths may be used as a return address. */
const safeReturn = (v: FormDataEntryValue | null, fallback: string) => {
  const s = typeof v === "string" ? v : "";
  const url = s.startsWith("/admin/") && !s.startsWith("//") ? s : fallback;
  // Add a fresh "saved" token (before any #hash) so the open page always re-renders.
  const [path, hash] = url.split("#");
  const clean = path!.replace(/([?&])saved=[^&]*&?/, "$1").replace(/[?&]$/, "");
  return `${clean}${clean.includes("?") ? "&" : "?"}saved=${Date.now().toString(36)}${hash ? `#${hash}` : ""}`;
};

export async function savePlanAction(year: number, _p: ActionState, fd: FormData) {
  return handleForm(fd, seasonPlanSchema, async (d, actor) => {
    await saveSeasonPlan(actor, year, d);
    return ws(year, "#plan");
  });
}

export async function savePlanStandingsAction(year: number, _p: ActionState, fd: FormData) {
  return handleForm(fd, planStandingsSchema, async (rows, actor) => {
    await setPlanStandings(actor, year, rows);
    return ws(year, "#plan");
  });
}

export async function addPlanItemAction(year: number, _p: ActionState, fd: FormData) {
  return handleForm(fd, planItemSchema, async (d, actor) => {
    await addPlanItem(actor, year, d);
    return ws(year, "#plan");
  });
}

export async function deletePlanItemAction(year: number, id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deletePlanItem(actor, id);
    return ws(year, "#plan");
  });
}

export async function approvePlanAction(year: number, _p: ActionState, fd: FormData) {
  return handleCommand(async (actor) => {
    await approveSeasonPlan(actor, year, String(fd.get("note") ?? "").trim() || null);
    return ws(year);
  });
}

export async function reopenPlanAction(year: number, _p: ActionState, fd: FormData) {
  return handleForm(fd, reasonSchema, async (d, actor) => {
    await reopenSeasonPlan(actor, year, d.reason);
    return ws(year, "#plan");
  });
}

export async function completeSeasonAction(year: number, _p: ActionState, fd: FormData) {
  return handleForm(fd, completeSeasonSchema, async (d, actor) => {
    await completeSeason(actor, year, d);
    return ws(year);
  });
}

export async function reopenSeasonAction(year: number, _p: ActionState, fd: FormData) {
  return handleForm(fd, reasonSchema, async (d, actor) => {
    await reopenSeasonCompletion(actor, year, d.reason);
    return ws(year);
  });
}

export async function runContinuityAction(_p: ActionState, fd: FormData) {
  return handleCommand(async (actor) => {
    const num = (k: string) => {
      const v = String(fd.get(k) ?? "").trim();
      return v && /^\d{4}$/.test(v) ? Number(v) : null;
    };
    const from = num("from");
    const to = num("to");
    const run = await runContinuity(actor, from, to);
    return safeReturn(fd.get("returnTo"), `/admin/canon/continuity?run=${run.id}`);
  });
}

export async function approveExceptionAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, exceptionSchema, async (d, actor) => {
    await approveException(actor, d);
    return safeReturn(fd.get("returnTo"), "/admin/canon/continuity");
  });
}

export async function revokeExceptionAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, reasonSchema, async (d, actor) => {
    await revokeException(actor, id, d.reason);
    return safeReturn(fd.get("returnTo"), "/admin/canon/continuity");
  });
}
