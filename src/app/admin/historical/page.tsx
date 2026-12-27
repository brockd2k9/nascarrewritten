import Link from "next/link";
import { AdminForm } from "@/components/admin/AdminForm";
import { TextArea } from "@/components/admin/fields";
import { Card, PageHeader, Pill } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { previewHistoricalAction } from "./actions";

export const metadata = { title: "Real-Life Reference Data" };

const TEMPLATE = "driver,series,year,starts,wins,poles,top5,top10,laps_led,dnf,championships,final_position,points,source_title,source_url,confidence,last_verified,notes";

export default async function HistoricalImportsPage() {
  const [imports, counts] = await Promise.all([
    db.historicalImport.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { id: true, fileName: true, status: true, createdAt: true, approvedAt: true, _count: { select: { lines: true } } } }),
    db.historicalStatLine.groupBy({ by: ["status"], _count: true }),
  ]);
  return (
    <>
      <PageHeader title="Real-Life Reference Data" kicker="Rewritten vs. real life · admin only" />
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <Card title="Import History">
          <p className="mb-2 text-xs text-ink-3">
            Real-world figures are a reference beside the archive. They are kept in their own table, never in results, entries or statistics. A line appears on the public
            comparison only once its import is approved and its confidence is Verified or Single source.
          </p>
          <p className="mb-2 text-xs">{counts.map((c) => `${c._count} ${c.status.toLowerCase()}`).join(" · ") || "No lines yet."}</p>
          <table className="agate">
            <thead><tr><th>File</th><th>Previewed</th><th className="r">Lines</th><th>Status</th></tr></thead>
            <tbody>
              {imports.length === 0 && <tr><td colSpan={4} className="text-ink-3 italic">Nothing imported yet.</td></tr>}
              {imports.map((i) => (
                <tr key={i.id}>
                  <td><Link className="link" href={`/admin/historical/${i.id}`}>{i.fileName}</Link></td>
                  <td className="text-xs">{i.createdAt.toISOString().slice(0, 16).replace("T", " ")}</td>
                  <td className="r">{i._count.lines}</td>
                  <td><Pill tone={i.status === "APPROVED" ? "ok" : i.status === "REJECTED" ? "bad" : "warn"}>{i.status.toLowerCase()}</Pill></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Import a File">
          <AdminForm action={previewHistoricalAction} submitLabel="Preview">
            <p className="text-xs text-ink-3">
              Step 1 of 2: the file is checked and matched to the archive&apos;s drivers and series, and nothing is published. Step 2 is approval, on the next page.
            </p>
            <label className="block text-sm">
              <span className="display tracking-wider block text-xs text-ink-2">CSV file</span>
              <input type="file" name="file" accept=".csv,text/csv" className="text-sm" />
            </label>
            <TextArea name="content" label="…or paste CSV" rows={6} mono />
            <details className="text-xs">
              <summary className="link cursor-pointer">Columns</summary>
              <pre className="mt-1 whitespace-pre-wrap break-all bg-paper-2 p-2">{TEMPLATE}</pre>
              <ul className="mt-1 list-disc pl-5 text-ink-2">
                <li>series: <code>cup</code> or <code>gn</code>. The real second series (Busch) is compared with the Grand National Series.</li>
                <li>year blank: career totals in that series.</li>
                <li>A blank figure is not known, never zero.</li>
                <li>confidence: VERIFIED, SINGLE_SOURCE, CONFLICTING or UNVERIFIED. Every row needs a source title.</li>
                <li>last_verified: YYYY-MM-DD.</li>
              </ul>
            </details>
          </AdminForm>
        </Card>
      </div>
    </>
  );
}
