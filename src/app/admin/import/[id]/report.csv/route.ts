import { getSessionUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { toCsv } from "@/import/csv";
import { reportCsvRows, type ImportReport } from "@/import/service";

/** The last validation report of an import as CSV (errors, warnings and notes with file and row). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getSessionUser())) return new Response("Sign in first.", { status: 401 });
  const { id } = await params;
  const b = await db.importBatch.findUnique({ where: { id } });
  if (!b?.report) return new Response("No report for this import yet.", { status: 404 });
  const report = b.report as unknown as ImportReport;
  const rows = reportCsvRows(report);
  if (b.error) rows.unshift(["error", "COMMIT_FAILED", "", "", "", b.error]);
  const body = toCsv(["Level", "Code", "File", "Row / path", "Subject", "Message"], rows);
  return new Response(body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="import-${id}-report.csv"` } });
}
