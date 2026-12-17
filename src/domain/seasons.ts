import "server-only";
import type { z } from "zod";
import type { Tx } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import type { seasonSchema } from "@/lib/validation/entities";
import { audited, type Actor } from "./audit";

type SeasonInput = z.infer<typeof seasonSchema>;

export async function createSeason(actor: Actor, input: SeasonInput) {
  return audited(actor, `Created ${input.year} season`, async (tx, log) => {
    const row = await tx.season.create({ data: { ...input, lockReason: input.isLocked ? input.lockReason : null } });
    await log.created("Season", row);
    return row;
  });
}

/**
 * Unlocking a locked season is a continuity-sensitive act: it requires a
 * documented reason, which is stored on the ChangeSet.
 */
export async function updateSeason(actor: Actor, id: string, input: SeasonInput, reason?: string | null) {
  return audited(
    actor,
    `Updated ${input.year} season`,
    async (tx, log) => {
      const before = await tx.season.findUniqueOrThrow({ where: { id } });
      if (before.isLocked && !input.isLocked && !reason) {
        throw new DomainError("Unlocking a locked season requires a reason for the change.", {
          _reason: ["Explain why this season is being unlocked"],
        });
      }
      if (before.isLocked && input.isLocked && (before.year !== input.year || before.seriesId !== input.seriesId)) {
        throw new DomainError("This season is locked. Unlock it before changing its year or series.");
      }
      const after = await tx.season.update({
        where: { id },
        data: { ...input, lockReason: input.isLocked ? input.lockReason : null },
      });
      await log.updated("Season", before, after);
      return after;
    },
    { reason, rebuildStats: (tx) => hasPublishedResults(tx, id) },
  );
}

export async function deleteSeason(actor: Actor, id: string) {
  return audited(actor, "Deleted season", async (tx, log) => {
    const before = await tx.season.findUniqueOrThrow({ where: { id }, include: { _count: { select: { races: true } } } });
    if (before.isLocked) throw new DomainError("This season is locked and cannot be deleted.");
    if (before._count.races > 0) throw new DomainError("Delete or move this season's races first.");
    const { _count, ...row } = before;
    void _count;
    await tx.season.delete({ where: { id } });
    await log.deleted("Season", row);
  });
}

async function hasPublishedResults(tx: Tx, seasonId: string) {
  return (await tx.race.count({ where: { seasonId, OR: [{ resultsState: "PUBLISHED" }, { status: "CANCELLED" }] } })) > 0;
}

/** Guard used by every race/result write. */
export async function assertSeasonWritable(tx: Tx, seasonId: string) {
  const season = await tx.season.findUnique({ where: { id: seasonId }, select: { isLocked: true, year: true } });
  if (!season) throw new DomainError("Season not found.");
  if (season.isLocked) {
    throw new DomainError(`The ${season.year} season is locked. Unlock it (with a reason) before changing its races or results.`);
  }
}
