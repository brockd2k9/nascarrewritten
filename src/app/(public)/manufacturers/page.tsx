import Link from "next/link";
import { ActiveSections } from "@/components/public/ActiveSections";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Val } from "@/components/ui/Val";
import { ProfilePicture } from "@/components/public/ProfilePicture";
import { db } from "@/lib/db";
import { profilePictures } from "@/lib/queries/editorial";
import { activeMakes, splitList } from "@/lib/queries/active";
import { getUniverse } from "@/lib/universe";

export const metadata = { title: "Manufacturers" };

export default async function ManufacturersPage() {
  const u = await getUniverse();
  const [all, act] = await Promise.all([db.manufacturer.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { models: true } } } }), activeMakes(u)]);
  const { active, former } = splitList(all, act);
  const makes = [...active, ...former];
  const pics = await profilePictures(u, "manufacturerId", makes.map((m) => m.id));
  const table = (rows: typeof makes) => (
    <table className="agate max-w-2xl">
      <thead><tr><th>Make</th><th>Country</th><th className="r">Models on file</th></tr></thead>
      <tbody>
        {rows.map((m) => (
          <tr key={m.id}>
            <td><span className="flex items-center gap-2"><ProfilePicture photo={pics.get(m.id)} name={m.name} kind="make" size="xs" /><Link className="link font-semibold" href={`/manufacturers/${m.slug}`}>{m.name}</Link></span></td>
            <td><Val v={m.country} /></td>
            <td className="r">{m._count.models}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <>
      <SectionHeading as="h1" kicker="Makes and models">Manufacturers</SectionHeading>
      {makes.length === 0 ? (
        <EmptyState title="No manufacturers have been added to the archive yet." />
      ) : (
        <ActiveSections year={act.year} noun="makes" active={active.length ? table(active) : null} former={former.length ? table(former) : null} />
      )}
    </>
  );
}
