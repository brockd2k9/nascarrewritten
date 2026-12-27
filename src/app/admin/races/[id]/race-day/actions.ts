"use server";

import { technicalDetail } from "@/lib/admin-actions";
import { redirect } from "next/navigation";
import type { z } from "zod";
import { saveCautions, saveDataStatuses, saveRedFlags, saveWeatherDelays, updateRaceDay } from "@/domain/race-details";
import { handleForm } from "@/lib/admin-actions";
import { requireAdmin } from "@/lib/auth/guard";
import { DomainError, type ActionState } from "@/lib/validation/form";
import { cautionRowSchema, DATA_CATEGORY_LABELS, delayRowSchema, raceDaySchema, redFlagRowSchema } from "@/lib/validation/results";

const here = (raceId: string) => `/admin/races/${raceId}/race-day?saved=1`;

export async function updateRaceDayAction(raceId: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, raceDaySchema, async (d, actor, reason) => {
    await updateRaceDay(actor, raceId, d, reason);
    return here(raceId);
  });
}

/** Shared pipeline for the ordered row editors: parse JSON rows, validate each, save. */
async function saveRows<S extends z.ZodType>(
  fd: FormData,
  schema: S,
  save: (actor: { id: string }, rows: z.output<S>[], reason: string | null) => Promise<unknown>,
  raceId: string,
): Promise<ActionState> {
  const user = await requireAdmin();
  const reason = String(fd.get("_reason") ?? "").trim() || null;
  let raw: unknown;
  try {
    raw = JSON.parse(String(fd.get("rows") ?? "[]"));
  } catch {
    return { ok: false, message: "The table could not be read. Reload the page.", submission: Date.now() };
  }
  if (!Array.isArray(raw)) return { ok: false, message: "The table could not be read.", submission: Date.now() };
  const rows: z.output<S>[] = [];
  const fieldErrors: Record<string, string[]> = {};
  raw.forEach((r, i) => {
    const p = schema.safeParse(r);
    if (p.success) rows.push(p.data);
    else for (const issue of p.error.issues) (fieldErrors[`rows.${i}.${issue.path.join(".")}`] ??= []).push(issue.message);
  });
  if (Object.keys(fieldErrors).length) return { ok: false, message: "Some cells need attention — hover the red cells. Nothing was saved.", fieldErrors, submission: Date.now() };
  try {
    await save({ id: user.id }, rows, reason);
  } catch (e) {
    if (e instanceof DomainError) return { ok: false, message: e.message, fieldErrors: e.fieldErrors, submission: Date.now() };
    console.error(e);
    return { ok: false, message: `Something went wrong while saving. Nothing was changed. (${technicalDetail(e)})`, submission: Date.now() };
  }
  redirect(here(raceId));
}

export async function saveCautionsAction(raceId: string, _p: ActionState, fd: FormData) {
  return saveRows(fd, cautionRowSchema, (a, rows, reason) => saveCautions(a, raceId, rows, reason), raceId);
}
export async function saveRedFlagsAction(raceId: string, _p: ActionState, fd: FormData) {
  return saveRows(fd, redFlagRowSchema, (a, rows, reason) => saveRedFlags(a, raceId, rows, reason), raceId);
}
export async function saveDelaysAction(raceId: string, _p: ActionState, fd: FormData) {
  return saveRows(fd, delayRowSchema, (a, rows, reason) => saveWeatherDelays(a, raceId, rows, reason), raceId);
}

export async function saveDataStatusAction(raceId: string, _p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireAdmin();
  const reason = String(fd.get("_reason") ?? "").trim() || null;
  const values = Object.fromEntries(
    Object.keys(DATA_CATEGORY_LABELS).map((c) => [c, { status: String(fd.get(`status_${c}`) ?? ""), notes: String(fd.get(`notes_${c}`) ?? "").trim() || null }]),
  ) as Parameters<typeof saveDataStatuses>[2];
  try {
    await saveDataStatuses({ id: user.id }, raceId, values, reason);
  } catch (e) {
    if (e instanceof DomainError) return { ok: false, message: e.message, fieldErrors: e.fieldErrors, submission: Date.now() };
    console.error(e);
    return { ok: false, message: `Something went wrong while saving. Nothing was changed. (${technicalDetail(e)})`, submission: Date.now() };
  }
  redirect(here(raceId));
}
