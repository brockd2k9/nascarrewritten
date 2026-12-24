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

export const metadata = { title: "Tracks" };

export default async function TracksPage() {
  const u = await getUniverse();
  const tracks = await db.track.findMany({
    where: visible.track(u),
    orderBy: { name: "asc" },
    include: { _count: { select: { races: { where: { OR: [visible.race(u), visible.race(u, "grand-national")] } } } } },
  });
  const pics = await profilePictures(u, "trackId", tracks.map((t) => t.id));
  return (
    <>
      <SectionHeading as="h1" kicker="Speedways, short tracks and road courses">Tracks</SectionHeading>
      {tracks.length === 0 ? (
        <EmptyState title="No tracks have been added to the archive yet." />
      ) : (
        <table className="agate max-w-4xl">
          <thead><tr><th>Track</th><th>Location</th><th>Years</th><th className="r">Races on file</th></tr></thead>
          <tbody>
            {tracks.map((t) => (
              <tr key={t.id}>
                <td><span className="flex items-center gap-2"><ProfilePicture photo={pics.get(t.id)} name={t.name} kind="track" size="xs" /><Link className="link font-semibold" href={`/tracks/${t.slug}`}>{t.name}</Link></span></td>
                <td><Val v={[t.city, t.state].filter(Boolean).join(", ") || null} /></td>
                <td className="num"><Val v={yearRange(t.openedYear, t.closedYear && t.closedYear <= u.currentYear ? t.closedYear : null)} /></td>
                <td className="r">{t._count.races}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
