"use server";

import { revalidatePath } from "next/cache";
import { handleCommand } from "@/lib/admin-actions";
import type { ActionState } from "@/lib/validation/form";
import { restoreArticleBatch } from "@/domain/article-cleanup";

export async function restoreBatchAction(batch: string, _prev: ActionState, _fd: FormData): Promise<ActionState> {
  return handleCommand(async (actor) => {
    await restoreArticleBatch(actor, batch);
    revalidatePath("/news");
    return "/admin/content/backups?saved=1";
  });
}
