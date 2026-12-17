import "server-only";
import type { z } from "zod";
import { DomainError } from "@/lib/validation/form";
import type { adjustmentSchema } from "@/lib/validation/results";
import { audited, type Actor } from "./audit";
import { assertSeasonWritable } from "./seasons";

/**
 * Points adjustments: the only way to change a championship total other
 * than through race results. Each carries a mandatory written reason and
 * recalculates the standings in the same transaction.
 */

type Input = z.infer<typeof adjustmentSchema>;

export async function createAdjustment(actor: Actor, seasonId: string, input: Input) {
  return audited(
    actor,
    `Points adjustment (${input.delta > 0 ? "+" : ""}${input.delta})`,
    async (tx, log) => {
      await assertSeasonWritable(tx, seasonId);
      if (input.raceId) {
        const race = await tx.race.findUnique({ where: { id: input.raceId }, select: { seasonId: true } });
        if (!race || race.seasonId !== seasonId) throw new DomainError("The race must belong to this season.", { raceId: ["Not in this season"] });
      }
      const row = await tx.pointsAdjustment.create({
        data: {
          seasonId,
          championship: input.championship,
          personId: input.championship === "DRIVER" ? input.personId : null,
          teamId: input.championship === "OWNER" ? input.teamId : null,
          carNumber: input.championship === "OWNER" ? input.carNumber : null,
          raceId: input.raceId,
          delta: input.delta,
          reason: input.reason,
        },
      });
      await log.created("PointsAdjustment", row);
      return row;
    },
    { reason: input.reason, rebuildStats: true },
  );
}

export async function deleteAdjustment(actor: Actor, seasonId: string, id: string, reason: string | null) {
  if (!reason) throw new DomainError("Give a reason for removing this adjustment.", { _reason: ["Required"] });
  return audited(
    actor,
    "Removed points adjustment",
    async (tx, log) => {
      await assertSeasonWritable(tx, seasonId);
      const before = await tx.pointsAdjustment.findUniqueOrThrow({ where: { id } });
      if (before.seasonId !== seasonId) throw new DomainError("That adjustment belongs to another season.");
      await tx.pointsAdjustment.delete({ where: { id } });
      await log.deleted("PointsAdjustment", before);
    },
    { reason, rebuildStats: true },
  );
}
