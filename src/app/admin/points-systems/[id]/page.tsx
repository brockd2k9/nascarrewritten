import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { Card, PageHeader, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { describeRules, normalizeRules } from "@/stats/rules";
import { deletePointsSystemAction, updatePointsSystemAction } from "../actions";
import { PointsSystemForm } from "../PointsSystemForm";

export default async function EditPointsSystemPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const system = await db.pointsSystem.findUnique({
    where: { id },
    include: {
      driverSeasons: { select: { id: true, year: true }, orderBy: { year: "asc" } },
      ownerSeasons: { select: { id: true, year: true }, orderBy: { year: "asc" } },
    },
  });
  if (!system) notFound();
  let summary: string[] = [];
  try {
    summary = describeRules(normalizeRules(system.kind, system.rules));
  } catch {
    summary = ["These stored rules are invalid. Re-save the form to repair them."];
  }
  return (
    <>
      <PageHeader
        title={system.name}
        kicker="Points system"
        back={{ href: "/admin/points-systems", label: "Points systems" }}
        actions={<ActionButton action={deletePointsSystemAction.bind(null, id)} label="Delete" confirm="Delete this points system?" />}
      />
      <SavedNotice saved={saved} />
      <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
        <PointsSystemForm action={updatePointsSystemAction.bind(null, id)} system={system} />
        <div className="space-y-6">
          <Card title="Used By">
            <ul className="text-sm space-y-1">
              {system.driverSeasons.map((s) => (
                <li key={`d${s.id}`}><Link className="link" href={`/admin/seasons/${s.id}`}>{s.year}</Link> — drivers</li>
              ))}
              {system.ownerSeasons.map((s) => (
                <li key={`o${s.id}`}><Link className="link" href={`/admin/seasons/${s.id}`}>{s.year}</Link> — owners</li>
              ))}
              {system.driverSeasons.length + system.ownerSeasons.length === 0 && <li className="text-ink-3">Not assigned to any season.</li>}
            </ul>
          </Card>
          <Card title="How Points Are Earned">
            <ul className="text-sm space-y-1 list-disc pl-4">
              {summary.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
