import "server-only";
import { db } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import { measureByKey } from "@/simulation/safety";
import { audited, type Actor } from "./audit";

/** A safety measure proposed by hand (not after a death): it waits for approval like any other. */
export async function proposeSafetyMeasure(actor: Actor, key: string, year: number, reason: string) {
  const m = measureByKey(key);
  if (!m) throw new DomainError("Choose a safety measure.");
  if (year < m.earliest) throw new DomainError(`${m.name}: the technology is not available before ${m.earliest}.`);
  if (await db.safetyMeasure.findUnique({ where: { key } })) throw new DomainError(`${m.name} has already been adopted.`);
  const open = await db.consequenceProposal.findFirst({ where: { kind: "SAFETY_MEASURE", status: { in: ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"] }, payload: { path: ["key"], equals: key } }, select: { id: true } });
  if (open) throw new DomainError(`${m.name} is already proposed and waiting for a decision.`);
  return audited(actor, `Safety measure proposed: ${m.name} from ${year}`, async (tx, log) => {
    const row = await tx.consequenceProposal.create({
      data: {
        kind: "SAFETY_MEASURE",
        title: `${m.name} from ${year}`,
        whatHappened: reason,
        rationale: "Written by an administrator.",
        immediateEffects: `None to any record. From ${year} on, simulated crashes are ${Math.round((1 - m.factor) * 100)}% less likely to be fatal.`,
        futureEffects: "Every later season is simulated with the measure in force. A rule change article is published when it is approved.",
        seasonYear: year,
        affectedYears: [year],
        payload: { key: m.key, name: m.name, description: m.description, year, factor: m.factor, personId: null, raceId: null, reason },
      },
    });
    await log.created("ConsequenceProposal", row);
    return row;
  });
}
