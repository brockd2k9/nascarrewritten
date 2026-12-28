"use server";

import { revalidatePath } from "next/cache";
import { handleCommand } from "@/lib/admin-actions";
import type { ActionState } from "@/lib/validation/form";
import { DomainError } from "@/lib/validation/form";
import { approveHistoricalImport, previewHistoricalImport, rejectHistoricalImport } from "@/historical/service";

export async function previewHistoricalAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return handleCommand(async (actor) => {
    const file = fd.get("file");
    const pasted = String(fd.get("content") ?? "");
    const hasFile = typeof file === "object" && file !== null && "text" in file && file.size > 0;
    const content = hasFile ? await file.text() : pasted;
    if (!content.trim()) throw new DomainError("Choose a CSV file or paste its contents.");
    const imp = await previewHistoricalImport(actor, hasFile ? file.name : "pasted.csv", content);
    revalidatePath("/admin/historical");
    return `/admin/historical/${imp.id}`;
  });
}

export async function approveHistoricalAction(id: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  return handleCommand(async (actor) => {
    await approveHistoricalImport(actor, id, String(fd.get("reason") ?? "") || null);
    revalidatePath("/compare/real-life");
    return `/admin/historical/${id}?saved=1`;
  });
}

export async function rejectHistoricalAction(id: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  return handleCommand(async (actor) => {
    await rejectHistoricalImport(actor, id, String(fd.get("reason") ?? "") || null);
    return `/admin/historical/${id}?saved=1`;
  });
}
