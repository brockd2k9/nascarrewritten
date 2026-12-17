import Link from "next/link";
import { EmptyRow, PageHeader } from "@/components/admin/ui";
import { db } from "@/lib/db";

export const metadata = { title: "Manufacturers" };

export default async function ManufacturersAdmin() {
  const makes = await db.manufacturer.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { models: true, entries: true } } } });
  return (
    <>
      <PageHeader title="Manufacturers" kicker="Register" actions={<Link href="/admin/manufacturers/new" className="btn">New manufacturer</Link>} />
      <table className="agate">
        <thead><tr><th>Make</th><th>Country</th><th className="r">Models</th><th className="r">Entries</th></tr></thead>
        <tbody>
          {makes.length === 0 && <EmptyRow cols={4}>No manufacturers yet.</EmptyRow>}
          {makes.map((m) => (
            <tr key={m.id}>
              <td><Link className="link font-semibold" href={`/admin/manufacturers/${m.id}`}>{m.name}</Link></td>
              <td>{m.country ?? "—"}</td>
              <td className="r">{m._count.models}</td>
              <td className="r">{m._count.entries}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
