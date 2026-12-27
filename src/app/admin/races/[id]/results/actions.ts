"use server";

import { technicalDetail } from "@/lib/admin-actions";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { removeDriver } from "@/domain/driver-removal";
import { followUpRideChange } from "@/domain/season-rides";
import { addRelief, deleteRelief, publishResults, quickCreateDriver, quickCreateTeam, saveResults, unpublishResults } from "@/domain/results";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { requireAdmin } from "@/lib/auth/guard";
import { displayName } from "@/lib/format";
import { DomainError, type ActionState } from "@/lib/validation/form";
import { quickPersonSchema, quickTeamSchema, reliefSchema, resultRowSchema, type ResultRow } from "@/lib/validation/results";

const here = (raceId: string) => `/admin/races/${raceId}/results`;

/** The grid posts every row as JSON in one field; each row is validated on its own. */
export async function saveResultsAction(raceId: string, _p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireAdmin();
  const reason = String(fd.get("_reason") ?? "").trim() || null;
  let raw: unknown;
  try {
    raw = JSON.parse(String(fd.get("rows") ?? "[]"));
  } catch {
    return { ok: false, message: "The grid could not be read. Reload the page.", submission: Date.now() };
  }
  if (!Array.isArray(raw)) return { ok: false, message: "The grid could not be read.", submission: Date.now() };
  const rows: ResultRow[] = [];
  const fieldErrors: Record<string, string[]> = {};
  raw.forEach((r, i) => {
    const parsed = resultRowSchema.safeParse(r);
    if (parsed.success) rows.push(parsed.data);
    else for (const issue of parsed.error.issues) (fieldErrors[`rows.${i}.${issue.path.join(".")}`] ??= []).push(issue.message);
  });
  if (Object.keys(fieldErrors).length) {
    const n = new Set(Object.keys(fieldErrors).map((k) => k.split(".")[1])).size;
    return { ok: false, message: `${n} row${n === 1 ? " needs" : "s need"} attention — hover the red cells for details. Nothing was saved.`, fieldErrors, submission: Date.now() };
  }
  try {
    await saveResults({ id: user.id }, raceId, rows, reason);
  } catch (e) {
    if (e instanceof DomainError) return { ok: false, message: e.message, fieldErrors: e.fieldErrors, submission: Date.now() };
    console.error(e);
    return { ok: false, message: `Something went wrong while saving. Nothing was changed. (${technicalDetail(e)})`, submission: Date.now() };
  }
  redirect(`${here(raceId)}?saved=1`);
}

export async function publishResultsAction(raceId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await publishResults(actor, raceId);
    return `${here(raceId)}?saved=published`;
  });
}

export async function unpublishResultsAction(raceId: string, _p: ActionState, fd: FormData) {
  return handleCommand(async (actor) => {
    await unpublishResults(actor, raceId, String(fd.get("_reason") ?? "").trim() || null);
    return `${here(raceId)}?saved=withdrawn`;
  });
}

export async function addReliefAction(raceId: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, reliefSchema, async (d, actor) => {
    await addRelief(actor, raceId, d);
    return `${here(raceId)}?saved=1`;
  });
}

export async function deleteReliefAction(raceId: string, id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteRelief(actor, raceId, id);
    return `${here(raceId)}?saved=1`;
  });
}

export type QuickResult = { ok: true; id: string; label: string } | { ok: false; message: string };

/** Called directly from the grid (no navigation): returns the new record. */
export async function quickCreateDriverAction(firstName: string, lastName: string): Promise<QuickResult> {
  const user = await requireAdmin();
  const parsed = quickPersonSchema.safeParse({ firstName, lastName });
  if (!parsed.success) return { ok: false, message: "Enter a first and last name." };
  try {
    const p = await quickCreateDriver({ id: user.id }, parsed.data);
    return { ok: true, id: p.id, label: displayName(p) };
  } catch (e) {
    return { ok: false, message: e instanceof DomainError ? e.message : "Could not create the driver." };
  }
}

export async function quickCreateTeamAction(name: string): Promise<QuickResult> {
  const user = await requireAdmin();
  const parsed = quickTeamSchema.safeParse({ name });
  if (!parsed.success) return { ok: false, message: "Enter the team name." };
  try {
    const t = await quickCreateTeam({ id: user.id }, parsed.data);
    return { ok: true, id: t.id, label: t.name };
  } catch (e) {
    return { ok: false, message: e instanceof DomainError ? e.message : "Could not create the team." };
  }
}

/** Take one driver out of this race; the cars behind move up. */
export async function removeDriverFromRaceAction(raceId: string, _p: ActionState, fd: FormData) {
  return handleCommand(async (actor) => {
    const personId = String(fd.get("personId") ?? "");
    if (!personId) throw new DomainError("Choose the driver to remove.");
    const next = await removeDriver(actor, { raceId }, personId, String(fd.get("_reason") ?? "").trim() || null);
    after(() => followUpRideChange(actor, next).catch((e) => console.error("Articles after removing a driver:", e)));
    return `${here(raceId)}?saved=removed`;
  });
}
