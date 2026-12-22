import { PageHeader } from "@/components/admin/ui";
import { personOptions } from "@/lib/admin-options";
import { db } from "@/lib/db";
import { createRelationshipAction } from "../../actions";
import { RelationshipForm } from "../../RelationshipForm";

export const metadata = { title: "Propose Relationship" };

export default async function NewRelationshipPage({ searchParams }: { searchParams: Promise<{ driverAId?: string; driverBId?: string; storylineId?: string; type?: string; startYear?: string }> }) {
  const sp = await searchParams;
  const [people, storylines] = await Promise.all([personOptions(), db.storyline.findMany({ select: { id: true, title: true, startYear: true }, orderBy: [{ startYear: "asc" }, { title: "asc" }] })]);
  return (
    <>
      <PageHeader title="Propose Relationship" kicker="Simulation Center · admin only" back={{ href: "/admin/simulation/relationships", label: "Driver Relationships" }} />
      <div className="max-w-3xl">
        <RelationshipForm action={createRelationshipAction} people={people} storylines={storylines} defaults={{ driverAId: sp.driverAId, driverBId: sp.driverBId, storylineId: sp.storylineId, type: sp.type, startYear: sp.startYear ? Number(sp.startYear) : undefined }} />
      </div>
    </>
  );
}
