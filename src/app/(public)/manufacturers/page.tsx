import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Val } from "@/components/ui/Val";
import { db } from "@/lib/db";

export const metadata = { title: "Manufacturers" };

export default async function ManufacturersPage() {
  const makes = await db.manufacturer.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { models: true } } } });
  return (
    <>
      <SectionHeading as="h1" kicker="Makes and models">Manufacturers</SectionHeading>
      {makes.length === 0 ? (
        <EmptyState title="No manufacturers have been added to the archive yet." />
      ) : (
        <table className="agate max-w-2xl">
          <thead><tr><th>Make</th><th>Country</th><th className="r">Models on file</th></tr></thead>
          <tbody>
            {makes.map((m) => (
              <tr key={m.id}>
                <td><Link className="link font-semibold" href={`/manufacturers/${m.slug}`}>{m.name}</Link></td>
                <td><Val v={m.country} /></td>
                <td className="r">{m._count.models}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
