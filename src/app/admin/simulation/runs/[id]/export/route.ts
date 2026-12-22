import { getSessionUser } from "@/lib/auth/session";
import { withSeconds } from "@/domain/sim-intervals";
import { formatInterval } from "@/simulation/interval";
import { db } from "@/lib/db";
import { toCsv } from "@/import/csv";
import type { SimulationReport } from "@/simulation/run";

/**
 * Export a simulation run (admin only): JSON = configuration, input snapshot
 * and full report; CSV = one row per car per race. Every file is labelled
 * as simulated so it cannot be mistaken for archive data.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user || user.role !== "ADMIN") return new Response("Administrators only.", { status: 401 });
  const { id } = await params;
  const run = await db.simulationRun.findUnique({ where: { id } });
  if (!run?.report) return new Response("This simulation has no results.", { status: 404 });
  const report = run.report as unknown as SimulationReport;
  const format = new URL(req.url).searchParams.get("format") === "csv" ? "csv" : "json";
  const base = `simulation-${run.seasonYear}-${run.type.toLowerCase()}-${run.seed}`;
  if (format === "json") {
    const body = JSON.stringify(
      {
        notice: "SIMULATED. Not historical results and not part of the NASCAR Rewritten archive.",
        id: run.id,
        title: run.title,
        type: run.type,
        status: run.status,
        seasonYear: run.seasonYear,
        seed: run.seed,
        modelVersion: run.modelVersion,
        inputChecksum: run.inputChecksum,
        resultChecksum: run.resultChecksum,
        config: run.config,
        inputSnapshot: run.inputSnapshot,
        validation: run.validation,
        report,
      },
      null,
      2,
    );
    return new Response(body, { headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="${base}.json"` } });
  }
  const rows = (await withSeconds(run)).races.flatMap((r) =>
    r.results.map((c) => [
      "SIMULATED", r.key, r.name, String(c.finishPosition ?? ""), String(c.startPosition ?? ""), String(c.qualifyingPosition ?? ""), c.qualifyingSpeedMph != null ? c.qualifyingSpeedMph.toFixed(3) : "", c.carNumber ?? "", c.driverName, c.teamName ?? "", c.manufacturerName ?? "",
      String(c.lapsCompleted ?? ""), formatInterval(c), String(c.lapsLed), c.outcome, c.status, String(c.driverPoints ?? ""), String(c.ownerPoints ?? ""),
    ]),
  );
  const body = toCsv(["Source", "Race key", "Race", "Finish", "Start", "Qualified", "Qualifying speed (simulated mph)", "Car", "Driver", "Team", "Make", "Laps", "Interval (simulated)", "Led", "Outcome", "Status", "Driver points", "Owner points"], rows);
  return new Response(body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${base}.csv"` } });
}
