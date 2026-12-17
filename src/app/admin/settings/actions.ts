"use server";

import { updateUniverse } from "@/domain/universe";
import { handleForm } from "@/lib/admin-actions";
import { universeSchema } from "@/lib/validation/entities";
import type { ActionState } from "@/lib/validation/form";

export async function saveUniverseAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return handleForm(fd, universeSchema, async (data, actor, reason) => {
    await updateUniverse(actor, data, reason);
    return "/admin/settings?saved=1";
  });
}
