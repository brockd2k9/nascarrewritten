/**
 * Enter the starting driver and team ratings (docs/canon/schedules/ratings.json),
 * estimated from real results. Simulation inputs only: never public, never
 * counted in a statistic, and editable like any other rating.
 *
 *   npx tsx --conditions=react-server scripts/ratings-enter.ts            # say what would be entered
 *   npx tsx --conditions=react-server scripts/ratings-enter.ts --commit   # enter
 *
 * Runs on every production deploy, but enters once: ratings an administrator
 * later changes or deletes stay that way. A driver or team that already has a
 * value for an attribute keeps it, and gets no estimate for that attribute.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { audited } from "@/domain/audit";
import { slugify } from "@/lib/slug";
import { isAttribute } from "@/simulation/attributes";

/** slug → attribute → [first season, value], in season order; each holds until the next. */
type Estimates = Record<string, Record<string, [number, number][]>>;
const SUMMARY = "Entered starting ratings estimated from real results";
const WHY: Record<string, string> = {
  rawSpeed: "real finishes and starting positions, with the car's share taken out",
  qualifying: "real starting positions compared with race pace",
  equipment: "real finishes and starting positions, with the driver's share taken out",
  reliability: "how often the team's cars really broke down, against the average car",
};

async function main() {
  const commit = process.argv.includes("--commit");
  if (await db.changeSet.count({ where: { summary: SUMMARY } })) return console.log("✓ Starting ratings already entered");
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("Needs an administrator (npm run db:seed).");
  const file = JSON.parse(readFileSync("docs/canon/schedules/ratings.json", "utf8")) as { drivers: Estimates; teams: Estimates };
  const people = new Map((await db.person.findMany({ select: { id: true, slug: true } })).map((p) => [p.slug, p.id]));
  const teams = new Map((await db.team.findMany({ select: { id: true, slug: true, name: true } })).flatMap((t) => [[slugify(t.name), t.id], [t.slug, t.id]] as const));
  const kept = new Set((await db.simRating.findMany({ select: { subjectId: true, attribute: true } })).map((r) => `${r.subjectId}|${r.attribute}`));

  const rows: (Prisma.SimRatingCreateManyInput & { id: string })[] = [];
  let missing = 0;
  for (const [subjectType, estimates, ids] of [["DRIVER", file.drivers, people], ["TEAM", file.teams, teams]] as const) {
    for (const [slug, attributes] of Object.entries(estimates)) {
      const subjectId = ids.get(slug);
      if (!subjectId) {
        missing++;
        continue;
      }
      for (const [attribute, periods] of Object.entries(attributes)) {
        if (!isAttribute(subjectType, attribute)) throw new Error(`ratings.json: "${attribute}" is not a ${subjectType.toLowerCase()} attribute`);
        if (kept.has(`${subjectId}|${attribute}`)) continue;
        for (const [i, [seasonFrom, value]] of periods.entries()) {
          rows.push({
            id: randomUUID(),
            subjectType,
            subjectId,
            ...(subjectType === "DRIVER" ? { personId: subjectId } : { teamId: subjectId }),
            attribute,
            value,
            seasonFrom,
            seasonTo: periods[i + 1] ? periods[i + 1]![0] - 1 : null,
            basis: "ESTIMATED" as const,
            explanation: `Estimated from real results up to ${seasonFrom}: ${WHY[attribute]}.`,
            createdById: admin.id,
          });
        }
      }
    }
  }
  const note = missing ? ` (${missing} drivers or teams not on file skipped)` : "";
  if (!commit) return console.log(`Would enter ${rows.length} ratings${note}. Run with --commit to enter them.`);
  await audited(
    { id: admin.id },
    SUMMARY,
    async (tx, log) => {
      for (let i = 0; i < rows.length; i += 1000) {
        const part = rows.slice(i, i + 1000);
        await tx.simRating.createMany({ data: part });
        await log.createdMany("SimRating", part);
      }
    },
    // Ratings touch no statistic; the option allows a long transaction.
    { reason: "Starting ratings from real results, requested by the administrator on December 22, 2026", rebuildStats: async () => false },
  );
  console.log(`Entered ${rows.length} ratings${note}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
