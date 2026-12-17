import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, PageHeader, Pill } from "@/components/admin/ui";
import { db } from "@/lib/db";

type Json = Record<string, unknown> | null;

const IGNORED = new Set(["updatedAt", "createdAt"]);

function show(v: unknown): string {
  if (v === null || v === undefined) return "∅ (unknown)";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function changedFields(before: Json, after: Json): string[] {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  return [...keys].filter((k) => !IGNORED.has(k) && JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k]));
}

export default async function ChangeSetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const set = await db.changeSet.findUnique({
    where: { id },
    include: { author: { select: { name: true } }, records: { orderBy: { createdAt: "asc" } } },
  });
  if (!set) notFound();
  return (
    <>
      <PageHeader title={set.summary} kicker={`Change set · ${set.createdAt.toISOString().slice(0, 19).replace("T", " ")} UTC`} back={{ href: "/admin/history", label: "Change history" }} />
      <p className="text-sm mb-4">
        By {set.author?.name ?? "—"} · <Pill>{set.status.toLowerCase()}</Pill>
        {set.reason && <> · Reason: <em>{set.reason}</em></>}
      </p>
      <div className="space-y-4">
        {set.records.map((r) => {
          const before = r.before as Json;
          const after = r.after as Json;
          const fields = r.operation === "UPDATE" ? changedFields(before, after) : Object.keys((after ?? before) ?? {}).filter((k) => !IGNORED.has(k));
          return (
            <Card
              key={r.id}
              title={`${r.operation} · ${r.entityType}`}
              actions={<Link className="text-xs text-gold-2 hover:underline" href={`/admin/history?entity=${r.entityType}&id=${r.entityId}`}>History of this record</Link>}
            >
              <div className="text-xs text-ink-3 mb-2 font-mono">{r.entityId}</div>
              <table className="agate">
                <thead>
                  <tr><th>Field</th>{r.operation !== "CREATE" && <th>Before</th>}{r.operation !== "DELETE" && <th>After</th>}</tr>
                </thead>
                <tbody>
                  {fields.map((f) => (
                    <tr key={f}>
                      <td className="font-mono text-xs">{f}</td>
                      {r.operation !== "CREATE" && <td className="text-xs break-all">{show(before?.[f])}</td>}
                      {r.operation !== "DELETE" && <td className="text-xs break-all">{show(after?.[f])}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          );
        })}
      </div>
    </>
  );
}
