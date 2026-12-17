import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { CanonPill, EmptyRow, PageHeader, Pill } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { humanize, sortName } from "@/lib/format";

export const metadata = { title: "Drivers & People" };

const ROLE_FILTERS = ["DRIVER", "OWNER", "CREW_CHIEF"] as const;

export default async function PeopleAdmin({ searchParams }: { searchParams: Promise<{ q?: string; role?: string; filter?: string }> }) {
  const { q, role, filter } = await searchParams;
  const where: Prisma.PersonWhereInput = {};
  if (q?.trim()) {
    const term = q.trim();
    where.OR = [
      { lastName: { contains: term, mode: "insensitive" } },
      { firstName: { contains: term, mode: "insensitive" } },
      { nickname: { contains: term, mode: "insensitive" } },
      { aliases: { some: { alias: { contains: term, mode: "insensitive" } } } },
    ];
  }
  if (role && (ROLE_FILTERS as readonly string[]).includes(role)) where.roles = { has: role as (typeof ROLE_FILTERS)[number] };
  if (filter === "no-birth") Object.assign(where, { birthDate: null, roles: { has: "DRIVER" } });
  const people = await db.person.findMany({
    where,
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: 500,
    include: { _count: { select: { entriesAsDriver: true } } },
  });

  return (
    <>
      <PageHeader title="Drivers & People" kicker="Register" actions={<Link href="/admin/people/new" className="btn">New person</Link>} />
      <form className="flex flex-wrap gap-2 mb-4 items-end">
        <input name="q" defaultValue={q} placeholder="Search name, nickname or alias" className="field-input max-w-xs" />
        <select name="role" defaultValue={role ?? ""} className="field-input max-w-[12rem]">
          <option value="">All roles</option>
          {ROLE_FILTERS.map((r) => <option key={r} value={r}>{humanize(r)}</option>)}
        </select>
        <button className="btn btn-secondary">Filter</button>
        {filter === "no-birth" && <Pill tone="warn">Showing drivers with unknown birth date</Pill>}
      </form>
      <table className="agate">
        <thead><tr><th>Name</th><th>Roles</th><th>Born</th><th className="r">Entries</th><th>Public</th><th>Canon</th></tr></thead>
        <tbody>
          {people.length === 0 && <EmptyRow cols={6}>No people match.</EmptyRow>}
          {people.map((p) => (
            <tr key={p.id}>
              <td>
                <Link className="link font-semibold" href={`/admin/people/${p.id}`}>{sortName(p)}</Link>
                {p.nickname && <span className="text-ink-3"> “{p.nickname}”</span>}
              </td>
              <td className="text-xs">{p.roles.map(humanize).join(", ") || "—"}</td>
              <td className="text-xs whitespace-nowrap">{formatPartialDate(p.birthDate, p.birthDatePrecision, "short") ?? "—"}</td>
              <td className="r">{p._count.entriesAsDriver}</td>
              <td>{p.isPublic ? "Yes" : <Pill>hidden</Pill>}</td>
              <td><CanonPill status={p.canonStatus} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {people.length === 500 && <p className="text-xs text-ink-3 mt-2">Showing the first 500. Use search to narrow.</p>}
    </>
  );
}
