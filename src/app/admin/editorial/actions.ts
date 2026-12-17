"use server";

import { flagStaleContent } from "@/editorial/stale";
import { handleCommand } from "@/lib/admin-actions";
import { db } from "@/lib/db";
import type { ActionState } from "@/lib/validation/form";

/**
 * Re-check every published text against the current record. Each flag is
 * its own small write, so this runs outside a single long transaction.
 */
export async function recheckAllAction(_p: ActionState, _fd: FormData) {
  return handleCommand(async () => {
    const r = await flagStaleContent(db);
    return `/admin/editorial?checked=${r.checked}&flagged=${r.flagged.length}`;
  });
}
