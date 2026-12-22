/**
 * Recalculate the tension of approved relationships that came from simulated
 * contact, with the scoring by what happened (incidentTension): approved
 * "competitive tension" relationships (and storyline rivalries recorded after
 * contact) get 50 + the incidents' points, and approved tension increases get
 * the incidents' points, instead of the earlier flat +4 / +2. Requested by the
 * administrator on December 22, 2026.
 *
 *   npx tsx --conditions=react-server scripts/sim-tension-recalc.ts            # say what would change
 *   npx tsx --conditions=react-server scripts/sim-tension-recalc.ts --commit   # change it
 *
 * Runs on every production deploy and changes a value only while it is still
 * the one the proposal set: a tension an administrator edited is left alone
 * (and listed). The incidents are the simulation's own, from its stored report.
 * Respectful rivalries (from close duels, not contact) are not touched.
 */
import "dotenv/config";
import { db } from "@/lib/db";
import { audited } from "@/domain/audit";
import { contactPairs, pairTension } from "@/simulation/consequences";
import type { SimulationReport } from "@/simulation/run";

const SUMMARY = "Recalculated tension from simulated contact by what happened";
const REASON = "The administrator asked for approved relationships to use the tension scoring by what happened in each incident (seriousness, position, lateness) instead of a flat value.";

type Change =
  | { kind: "relationship"; id: string; label: string; from: number; tension: number; intensity?: number }
  | { kind: "event"; id: string; label: string; from: number; tensionDelta: number };

async function main() {
  const commit = process.argv.includes("--commit");
  const proposals = await db.consequenceProposal.findMany({
    where: { status: "APPROVED", runId: { not: null }, kind: { in: ["NEW_RELATIONSHIP", "RELATIONSHIP_CHANGE"] }, personId: { not: null }, person2Id: { not: null } },
    select: { id: true, kind: true, runId: true, payload: true, personId: true, person2Id: true, title: true },
  });
  if (!proposals.length) return console.log("✓ No approved relationships from simulated contact to recalculate");

  const reports = new Map<string, SimulationReport | null>();
  const changes: Change[] = [];
  const kept: string[] = [];
  for (const p of proposals) {
    if (!reports.has(p.runId!)) {
      const run = await db.simulationRun.findUnique({ where: { id: p.runId! }, select: { report: true } });
      reports.set(p.runId!, (run?.report as SimulationReport | null) ?? null);
    }
    const report = reports.get(p.runId!);
    if (!report) continue;
    const [a, b] = [p.personId!, p.person2Id!].sort();
    const pair = contactPairs(report.races).get(`${a}|${b}`);
    if (!pair) continue; // not from contact (e.g. close duels)
    const { delta } = pairTension(pair.events);
    const payload = (p.payload ?? {}) as Record<string, unknown>;
    const label = p.title.replace(/: .*$/, "");

    if (p.kind === "NEW_RELATIONSHIP") {
      if (payload.type === "RESPECTFUL_RIVALRY" || typeof payload.tension !== "number") continue;
      const rel = await db.driverRelationship.findFirst({
        where: {
          type: payload.type as never,
          startYear: payload.startYear as number,
          basis: "ALTERNATE_HISTORY",
          decision: "APPROVED",
          OR: [{ driverAId: a, driverBId: b }, { driverAId: b, driverBId: a }],
        },
      });
      if (!rel) continue;
      const tension = 50 + delta;
      if (rel.tension === tension) continue; // already right
      if (rel.tension !== payload.tension) {
        kept.push(`${label}: tension ${rel.tension} was set by an administrator, left as is (by what happened it would be ${tension})`);
        continue;
      }
      const intensity = payload.type === "COMPETITIVE_TENSION" && rel.intensity === payload.intensity ? Math.min(100, 35 + delta) : undefined;
      changes.push({ kind: "relationship", id: rel.id, label, from: rel.tension, tension, intensity });
    } else {
      if (typeof payload.tensionDelta !== "number") continue;
      const ev = await db.driverRelationshipEvent.findFirst({ where: { consequenceId: p.id } });
      if (!ev || ev.tensionDelta === delta) continue;
      if (ev.tensionDelta !== payload.tensionDelta) {
        kept.push(`${label}: event tension change ${ev.tensionDelta} was set by an administrator, left as is`);
        continue;
      }
      changes.push({ kind: "event", id: ev.id, label, from: ev.tensionDelta, tensionDelta: delta });
    }
  }

  for (const k of kept) console.log(`  · ${k}`);
  if (!changes.length) return console.log("✓ Tension from simulated contact already recalculated");
  for (const c of changes) console.log(`  ${c.label}: ${c.kind === "relationship" ? `tension ${c.from} → ${c.tension}` : `event +${c.from} → +${c.tensionDelta}`}`);
  if (!commit) return console.log(`Would recalculate ${changes.length} (run with --commit).`);

  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("Needs an administrator (npm run db:seed).");
  await audited(
    admin,
    SUMMARY,
    async (tx, log) => {
      for (const c of changes) {
        if (c.kind === "relationship") {
          const before = await tx.driverRelationship.findUniqueOrThrow({ where: { id: c.id } });
          const after = await tx.driverRelationship.update({ where: { id: c.id }, data: { tension: c.tension, ...(c.intensity !== undefined ? { intensity: c.intensity } : {}) } });
          await log.updated("DriverRelationship", before, after);
        } else {
          const before = await tx.driverRelationshipEvent.findUniqueOrThrow({ where: { id: c.id } });
          const after = await tx.driverRelationshipEvent.update({ where: { id: c.id }, data: { tensionDelta: c.tensionDelta } });
          await log.updated("DriverRelationshipEvent", before, after);
        }
      }
    },
    { reason: REASON },
  );
  console.log(`✓ Recalculated ${changes.length}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
