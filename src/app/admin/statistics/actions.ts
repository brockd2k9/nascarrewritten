"use server";

import { handleCommand } from "@/lib/admin-actions";
import { requireAdmin } from "@/lib/auth/guard";
import { db } from "@/lib/db";
import type { ActionState } from "@/lib/validation/form";
import { REBUILD_TX_OPTIONS, rebuildStats, verifyStats } from "@/stats/db";

export async function rebuildAction(_p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    // A rebuild changes no canonical data, so it writes a StatsRun, not a ChangeSet.
    await db.$transaction((tx) => rebuildStats(tx, `manual: admin ${actor.id}`, { full: true }), REBUILD_TX_OPTIONS);
    return "/admin/statistics?saved=rebuilt";
  });
}

export interface VerifyState extends ActionState {
  report?: { ok: boolean; discrepancies: number; sample: string[]; counts: Record<string, { stored: number; expected: number }> };
}

export async function verifyAction(_p: VerifyState, _fd: FormData): Promise<VerifyState> {
  await requireAdmin();
  const r = await verifyStats(db);
  return {
    ok: true,
    submission: Date.now(),
    report: {
      ok: r.ok,
      discrepancies: r.discrepancies.length,
      counts: r.counts,
      sample: r.discrepancies.slice(0, 20).map((d) => `${d.table} ${d.key}: ${d.kind}${d.fields ? ` (${d.fields.map((f) => f.field).join(", ")})` : ""}`),
    },
  };
}
