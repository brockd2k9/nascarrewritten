import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Val } from "@/components/ui/Val";
import { db } from "@/lib/db";
import { yearRange } from "@/lib/format";
import { visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";

export const metadata = { title: "Teams" };

export default async function TeamsPage() {
  const u = await getUniverse();
  const teams = await db.team.findMany({ where: visible.team(u), orderBy: { name: "asc" } });
  return (
    <>
      <SectionHeading as="h1" kicker="Car owners and race teams">Teams</SectionHeading>
      {teams.length === 0 ? (
        <EmptyState title="No teams have been added to the archive yet." />
      ) : (
        <table className="agate max-w-3xl">
          <thead>
            <tr><th>Team</th><th>Base</th><th>Years</th></tr>
          </thead>
          <tbody>
            {teams.map((t) => (
              <tr key={t.id}>
                <td><Link className="link font-semibold" href={`/teams/${t.slug}`}>{t.name}</Link></td>
                <td><Val v={t.baseLocation} /></td>
                <td className="num"><Val v={yearRange(t.foundedYear, t.closedYear && t.closedYear <= u.currentYear ? t.closedYear : null)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
