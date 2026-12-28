import Link from "next/link";
import { ActiveSections } from "@/components/public/ActiveSections";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Val } from "@/components/ui/Val";
import { ProfilePicture } from "@/components/public/ProfilePicture";
import { db } from "@/lib/db";
import { profilePictures } from "@/lib/queries/editorial";
import { formatPartialDate } from "@/lib/dates";
import { sortName } from "@/lib/format";
import { activeDrivers, splitList } from "@/lib/queries/active";
import { visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";

export const metadata = { title: "Drivers" };

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

export default async function DriversPage({ searchParams }: { searchParams: Promise<{ letter?: string }> }) {
  const { letter: raw } = await searchParams;
  const letter = raw && /^[A-Z]$/i.test(raw) ? raw.toUpperCase() : null;
  const u = await getUniverse();
  const base = { ...visible.person(u), roles: { has: "DRIVER" as const } };
  const [all, initials, act] = await Promise.all([
    db.person.findMany({
      where: letter ? { ...base, lastName: { startsWith: letter, mode: "insensitive" } } : base,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: { id: true, slug: true, firstName: true, lastName: true, suffix: true, nickname: true, hometown: true, birthDate: true, birthDatePrecision: true },
    }),
    db.person.findMany({ where: base, select: { id: true, lastName: true } }),
    activeDrivers(u),
  ]);
  // Only drivers who have raced: the active ones first, then the rest.
  const { active, former } = splitList(all, act);
  const drivers = [...active, ...former];
  const pics = await profilePictures(u, "personId", drivers.map((d) => d.id));
  const present = new Set(initials.filter((p) => act.raced.has(p.id)).map((p) => p.lastName.charAt(0).toUpperCase()));

  const table = (rows: typeof drivers) => (
    <table className="agate max-w-4xl">
      <thead>
        <tr>
          <th>Driver</th>
          <th>Born</th>
          <th>Hometown</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((d) => (
          <tr key={d.id}>
            <td>
              <span className="flex items-center gap-2">
                <ProfilePicture photo={pics.get(d.id)} name={`${d.firstName} ${d.lastName}`} kind="driver" size="xs" />
                <span>
                  <Link href={`/drivers/${d.slug}`} className="link font-semibold">{sortName(d)}</Link>
                  {d.nickname && <span className="text-ink-3"> “{d.nickname}”</span>}
                </span>
              </span>
            </td>
            <td className="whitespace-nowrap"><Val v={formatPartialDate(d.birthDate, d.birthDatePrecision, "short")} /></td>
            <td><Val v={d.hometown} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <>
      <SectionHeading as="h1" kicker="Driver register">Drivers</SectionHeading>
      <nav aria-label="By last name" className="flex flex-wrap gap-1 mb-5 display text-sm">
        <Link href="/drivers" className={`px-2 py-0.5 border ${!letter ? "bg-ink text-paper border-ink" : "border-rule hover:border-ink"}`}>All</Link>
        {LETTERS.map((l) =>
          present.has(l) ? (
            <Link key={l} href={`/drivers?letter=${l}`} className={`px-2 py-0.5 border ${letter === l ? "bg-ink text-paper border-ink" : "border-rule hover:border-ink"}`}>
              {l}
            </Link>
          ) : (
            <span key={l} className="px-2 py-0.5 border border-transparent text-ink-3/50">{l}</span>
          ),
        )}
      </nav>
      {drivers.length === 0 ? (
        <EmptyState title={letter ? `No drivers on file under “${letter}”.` : "No drivers have been added to the archive yet."} />
      ) : (
        <ActiveSections year={act.year} noun="drivers" active={active.length ? table(active) : null} former={former.length ? table(former) : null} />
      )}
    </>
  );
}
