import "server-only";
import type { Tx } from "@/lib/db";
import { displayName } from "@/lib/format";
import type { ImportIssue } from "@/import/bundle";

/**
 * After an import's dry-run recalculation, compare the calculated final
 * standings of the seasons it touches with the approved canon (season plans).
 * Mismatches are warnings, not errors: a season imported a few races at a
 * time legitimately has a different leader until it is finished. Completed
 * (approved) seasons are flagged as an error — reopen the completion first.
 */
export async function canonIssuesForImport(tx: Tx, years: number[]): Promise<ImportIssue[]> {
  if (!years.length) return [];
  const plans = await tx.seasonPlan.findMany({
    where: { year: { in: years }, status: "APPROVED" },
    include: { standings: { where: { position: { in: [1, 2] } }, include: { person: { select: { firstName: true, lastName: true, suffix: true } } } } },
  });
  const out: ImportIssue[] = [];
  for (const plan of plans) {
    if (plan.completedAt) {
      out.push({ level: "error", code: "CANON_SEASON_COMPLETE", message: `The ${plan.year} season has been approved as complete. Reopen its completion (with a reason) before importing into it.` });
    }
    const season = await tx.season.findFirst({ where: { year: plan.year, series: { isPremier: true } }, select: { id: true } });
    if (!season) continue;
    for (const st of plan.standings) {
      const row = await tx.standingsRow.findFirst({
        where: { seasonId: season.id, championship: "DRIVER", isFinal: true, position: st.position },
        select: { driverId: true },
      });
      if (!row || row.driverId === st.personId) continue;
      const calc = row.driverId ? await tx.person.findUnique({ where: { id: row.driverId }, select: { firstName: true, lastName: true, suffix: true } }) : null;
      const what = st.position === 1 ? "champion" : "runner-up";
      out.push({
        level: "warning",
        code: "CANON_STANDINGS",
        message: `Approved canon has ${displayName(st.person)} as ${plan.year} ${what}; after this import the calculated standings have ${calc ? displayName(calc) : "another driver"}. Expected while a season is partly entered; otherwise check the results.`,
      });
    }
  }
  return out;
}
