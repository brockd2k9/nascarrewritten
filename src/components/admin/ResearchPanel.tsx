import Link from "next/link";
import { db } from "@/lib/db";
import { ConfidencePill } from "./canon";
import { Card, Pill } from "./ui";

type Field = "personId" | "teamId" | "manufacturerId" | "trackId" | "raceId" | "divergenceNoteId" | "driverRelationshipId";

/** Research references attached to a record (admin only). */
export async function ResearchPanel({ field, id }: { field: Field; id: string }) {
  const rows = await db.researchReference.findMany({ where: { [field]: id }, orderBy: { createdAt: "asc" }, select: { id: true, kind: true, title: true, publisher: true, confidence: true } });
  return (
    <Card title="Research" actions={<Link className="text-xs text-gold-2 hover:underline" href={`/admin/research/new?${field}=${id}`}>Add</Link>}>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-3">No sources or notes attached.</p>
      ) : (
        <ul className="text-sm space-y-1">
          {rows.map((r) => (
            <li key={r.id}>
              <ConfidencePill confidence={r.confidence} /> {r.kind === "NOTE" && <Pill>note</Pill>} <Link className="link" href={`/admin/research/${r.id}`}>{r.title}</Link>
              {r.publisher && <span className="text-xs text-ink-3"> — {r.publisher}</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
