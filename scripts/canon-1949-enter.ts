/**
 * Enter the APPROVED 1949 season in the archive through the standard import
 * path: dry run (rolled back) → checks → one audited commit with statistics
 * rebuilt and verified in the same transaction.
 *
 *   npx tsx --conditions=react-server scripts/canon-1949-enter.ts            # dry run only
 *   npx tsx --conditions=react-server scripts/canon-1949-enter.ts --commit   # enter and publish
 *
 * Authorized by the administrator on December 21, 2026 (entry and
 * publication). It does NOT approve the season as complete and does NOT lock
 * it: both stay separate decisions.
 *
 * The bundle (docs/canon/1949/data/archive-bundle-1949.json) is generated
 * from the approved package by scripts/canon-1949-bundle.py. The points
 * system is created from the code preset (NASCAR_REWRITTEN_POINTS), because
 * the import format cannot express the half-distance rule (S5).
 *
 * Before committing, the dry run must show: no errors, every reference
 * resolvable, statistics verified, and the engine's final standings equal to
 * the approved ones (docs/canon/1949/data/points-rewritten.json) for every
 * driver and owner entry.
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { audited } from "@/domain/audit";
import { NASCAR_REWRITTEN_POINTS } from "@/stats/presets";
import { approveSeasonPlan, decideDivergence, runContinuity, saveSeasonPlan, setPlanStandings } from "@/domain/canon";
import { analyzeBatch, approveBatch, createBatch, saveDecisions, saveOptions, type ImportReport } from "@/import/service";

const BUNDLE = "docs/canon/1949/data/archive-bundle-1949.json";
const APPROVED = "docs/canon/1949/data/points-rewritten.json";
const POINTS_NAME = "NASCAR Rewritten Points";
const commit = process.argv.includes("--commit");

async function main() {
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("No active administrator account. Create one with npm run admin:create.");
  const actor = { id: admin.id };

  if ((await db.season.count({ where: { year: 1949, series: { isPremier: true } } })) > 0) throw new Error("1949 already exists in the archive; nothing was done.");

  // 1. Points system, exactly as approved (S1–S10).
  let ps = await db.pointsSystem.findFirst({ where: { name: POINTS_NAME } });
  if (!ps && commit) {
    ps = await audited(actor, `Created points system ${POINTS_NAME}`, async (tx, log) => {
      const row = await tx.pointsSystem.create({
        data: {
          slug: "nascar-rewritten-points",
          name: POINTS_NAME,
          description: "100-90-80…10 for the top ten; +5 qualifying pole; +1 led a lap; +1 most laps led; never below zero (scoring decisions S1–S10, approved Dec 19, 2026).",
          kind: "COMPOSITE",
          rules: NASCAR_REWRITTEN_POINTS as never,
        },
      });
      await log.created("PointsSystem", row);
      return row;
    }, { reason: "Approved NASCAR Rewritten points system (S1–S10), needed to enter 1949" });
  }

  // 2. The season bundle. Without the points system in the archive, it is
  // declared inside the bundle for the dry run only (same table and bonuses).
  const bundle = JSON.parse(readFileSync(BUNDLE, "utf8"));
  if (!ps) {
    bundle.pointsSystems = [{ name: POINTS_NAME, positions: [100, 90, 80, 70, 60, 50, 40, 30, 20, 10], beyondTable: 0, poleBonus: 5, ledLapBonus: 1, mostLapsLedBonus: 1, disqualifiedEarnPoints: false, zeroFloor: "RUNNING", tiebreakers: ["MOST_WINS", "BEST_FINISH_COUNTBACK", "MOST_POLES"] }];
  }
  const batch = await createBatch(actor, {
    type: "season",
    label: "1949 approved canon (entry authorized Dec 21, 2026)",
    files: [{ filename: "archive-bundle-1949.json", type: "season", content: JSON.stringify(bundle) }],
  });
  await saveOptions(batch.id, { results: "publish", content: "draft", defaultCanon: "HISTORICAL", skipRejectedRows: false });

  let report = await analyzeBatch(actor, batch.id);
  // Every reference is new to an empty archive: create each one. Nothing
  // is merged with an existing record.
  const pending = report.refs.filter((r) => !r.resolution);
  if (pending.length) {
    const refs: Record<string, { action: "create" }> = {};
    for (const r of pending) refs[r.key] = { action: "create" };
    await saveDecisions(batch.id, { refs: refs as never });
    report = await analyzeBatch(actor, batch.id);
  }
  summarize(report);
  const mismatches = compareStandings();
  if (!report.ok || (await mismatches).length) {
    console.log("\nNOT ENTERED.", report.blockers.join("; "));
    for (const m of await mismatches) console.log("  standings:", m);
    process.exitCode = 1;
    return;
  }
  if (!commit) {
    console.log("\nDry run clean. Nothing was written (run with --commit to enter).");
    return;
  }
  const r = await approveBatch(actor, batch.id, { reason: "Entering the approved 1949 canon (administrator authorization, Dec 21, 2026)", confirm: true });
  console.log(`\nCOMMITTED. ChangeSet ${r.changeSetId}:`, r.totals);
  const want = new Set<string>(bundle.people.map((p: { name: string }) => p.name));
  const misnamed = (await db.person.findMany()).map((p) => displayName(p)).filter((n) => !want.has(n));
  console.log(misnamed.length ? `People printed differently from the bundle: ${misnamed.join(", ")}` : `All ${want.size} people print exactly as in the results.`);
  if (misnamed.length) process.exitCode = 1;
  const after = await compareStandings();
  console.log(after.length ? `Post-commit standings mismatches: ${after.length}` : "Post-commit standings equal the approved standings for every entry.");
  if (after.length) {
    process.exitCode = 1;
    return;
  }

  // 3. Record the administrator's approvals already given: D1 (Dec 19) and
  // the 1949 canon with its top ten (Dec 20). Not "approve as complete", not a lock.
  const d1 = await db.divergenceNote.findFirst({ where: { year: 1949, decision: "PROPOSED" } });
  if (d1) await decideDivergence(actor, d1.id, { decision: "APPROVED", decisionNote: "Decision D1, approved by the administrator on December 19, 2026 (docs/canon/1949/README.md §13)." });
  const points = (await db.pointsSystem.findFirst({ where: { name: POINTS_NAME } }))!;
  await saveSeasonPlan(actor, 1949, {
    plannedRaceCount: 8,
    pointsSystemId: points.id,
    summary: "Eight-race Strictly Stock season with historical results, scored under the NASCAR Rewritten points system (D1). Drivers' champion Red Byron (368); owners' champion Raymond Parks #22 (368), runner-up Frank Christian #7 (364).",
    notes: "Approved package: docs/canon/1949 (README, research-final.md §16, scoring-audit.md). Open conflicts and unknowns stay labelled there (README §11–§12).",
  } as never);
  const approved = JSON.parse(readFileSync(APPROVED, "utf8"));
  const byName = new Map((await db.person.findMany()).map((p) => [displayName(p), p.id]));
  const top = approved.drivers.filter((d: { pos: number }) => d.pos <= 10).map((d: { pos: number; who: string }) => ({ position: d.pos, personId: byName.get(d.who)! }));
  await setPlanStandings(actor, 1949, top);
  await approveSeasonPlan(actor, 1949, "1949 canon and championship outcomes approved by the administrator on December 20, 2026.");
  const run = await runContinuity(actor, 1949, 1949);
  console.log(`Recorded D1 and the 1949 canon as approved. Continuity 1949: ${run.errors} errors, ${run.warnings} warnings, ${run.infos} info.`);
}

function summarize(report: ImportReport) {
  const by = (l: string) => report.issues.filter((i) => i.level === l);
  console.log(`ok=${report.ok} errors=${by("error").length} warnings=${by("warning").length} info=${by("info").length}`);
  console.log("totals:", report.totals);
  console.log("stats:", report.stats?.status, "discrepancies", report.stats?.discrepancies, JSON.stringify(report.stats?.champions));
  const count = new Map<string, number>();
  for (const i of report.issues) count.set(`${i.level}:${i.code}`, (count.get(`${i.level}:${i.code}`) ?? 0) + 1);
  for (const [k, n] of [...count].sort()) console.log(`  ${k} ×${n}`);
  for (const i of by("error").slice(0, 30)) console.log("  ERROR", i.code, i.message);
}

/** Final standings in the archive (after a commit) or approved claims check (dry run via the report). */
async function compareStandings(): Promise<string[]> {
  const season = await db.season.findFirst({ where: { year: 1949, series: { isPremier: true } } });
  if (!season) return []; // dry run: the import's own STANDINGS_MISMATCH check covers it
  const approved = JSON.parse(readFileSync(APPROVED, "utf8"));
  const rows = await db.standingsRow.findMany({ where: { seasonId: season.id, isFinal: true } });
  const people = new Map((await db.person.findMany()).map((p) => [p.id, displayName(p)]));
  const teams = new Map((await db.team.findMany()).map((t) => [t.id, t.name]));
  const out: string[] = [];
  const got = new Map<string, number>();
  for (const s of rows) {
    const key = s.championship === "DRIVER" ? `D|${people.get(s.driverId ?? "")}` : `O|${teams.get(s.teamId ?? "")}#${s.carNumber}`;
    got.set(key, Number(s.points));
  }
  if (rows.length === 0) out.push("no final standings in the archive");
  for (const d of approved.drivers) if (got.get(`D|${d.who}`) !== d.pts) out.push(`${d.who}: approved ${d.pts}, archive ${got.get(`D|${d.who}`)}`);
  for (const o of approved.owners) if (got.get(`O|${o.who}`) !== o.pts) out.push(`${o.who}: approved ${o.pts}, archive ${got.get(`O|${o.who}`)}`);
  return out;
}

main()
  .catch((e) => {
    console.error("Failed; nothing was committed.\n", e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
