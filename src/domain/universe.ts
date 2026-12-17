import "server-only";
import type { z } from "zod";
import { fromDateInput } from "@/lib/dates";
import type { universeSchema } from "@/lib/validation/entities";
import { audited, type Actor } from "./audit";

export async function updateUniverse(actor: Actor, input: z.infer<typeof universeSchema>, reason?: string | null) {
  const data = { currentDate: fromDateInput(input.currentDate!), siteTitle: input.siteTitle, tagline: input.tagline };
  return audited(
    actor,
    `Universe settings: clock set to ${input.currentDate}`,
    async (tx, log) => {
      const before = await tx.universeSetting.findUnique({ where: { id: 1 } });
      const after = await tx.universeSetting.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
      if (before) await log.updated("UniverseSetting", before, after);
      else await log.created("UniverseSetting", after);
      return after;
    },
    // The clock decides which races count, so moving it recalculates everything.
    { reason, rebuildStats: true },
  );
}
