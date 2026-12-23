import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Val } from "@/components/ui/Val";
import { ProfilePicture } from "@/components/public/ProfilePicture";
import { db } from "@/lib/db";
import { profilePictures } from "@/lib/queries/editorial";
import { yearRange } from "@/lib/format";
import { visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";

export const metadata = { title: "Teams" };

export default async function TeamsPage() {
  const u = await getUniverse();
  const teams = await db.team.findMany({ where: visible.team(u), orderBy: { name: "asc" } });
  const pics = await profilePictures(u, "teamId", teams.map((t) => t.id));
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
                <td><span className="flex items-center gap-2"><ProfilePicture photo={pics.get(t.id)} name={t.name} kind="team" size="xs" /><Link className="link font-semibold" href={`/teams/${t.slug}`}>{t.name}</Link></span></td>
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
