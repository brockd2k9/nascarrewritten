import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { DriverStatistics } from "@/components/public/DriverStatistics";
import { EmptyState } from "@/components/ui/EmptyState";
import { FactBox } from "@/components/ui/FactBox";
import { Markdown } from "@/components/ui/Markdown";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { db } from "@/lib/db";
import { ageOn, formatPartialDate } from "@/lib/dates";
import { displayName, fullName, humanize } from "@/lib/format";
import { findRedirect, publishedContent } from "@/lib/queries/public";
import { visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const p = await db.person.findUnique({ where: { slug }, select: { firstName: true, lastName: true, suffix: true } });
  return { title: p ? displayName(p) : "Driver" };
}

export default async function DriverPage({ params }: Props) {
  const { slug } = await params;
  const u = await getUniverse();
  const person = await db.person.findFirst({
    where: { ...visible.person(u), slug },
    include: {
      timeline: { where: visible.timeline(u), orderBy: [{ date: "asc" }, { createdAt: "asc" }] },
      ownerships: {
        where: { OR: [{ startDate: null }, { startDate: { lte: u.currentDate } }] },
        include: { team: { select: { slug: true, name: true } } },
        orderBy: { startDate: "asc" },
      },
    },
  });
  if (!person) {
    const r = await findRedirect("Person", slug);
    if (r) {
      const target = await db.person.findUnique({ where: { id: r.entityId }, select: { slug: true } });
      if (target) permanentRedirect(`/drivers/${target.slug}`);
    }
    notFound();
  }

  const bio = await publishedContent(u, { kind: "BIOGRAPHY", personId: person.id });
  const alive = !person.deathDate || person.deathDate > u.currentDate;
  const age = alive ? ageOn(person.birthDate, person.birthDatePrecision, u.currentDate) : null;
  const born = [formatPartialDate(person.birthDate, person.birthDatePrecision), person.birthPlace].filter(Boolean).join(" — ");
  const died =
    person.deathDate && person.deathDate <= u.currentDate
      ? [formatPartialDate(person.deathDate, person.deathDatePrecision), person.deathPlace].filter(Boolean).join(" — ")
      : null;
  const roleLabel = person.roles.length ? person.roles.map(humanize).join(" · ") : null;

  return (
    <>
      <SectionHeading as="h1" kicker={roleLabel ?? undefined}>
        {displayName(person)}
      </SectionHeading>
      {person.nickname && <p className="-mt-1 mb-6 display text-xl text-ink-2 tracking-wide">“{person.nickname}”</p>}

      <div className="grid gap-8 lg:grid-cols-[1fr_19rem]">
        <div className="space-y-8 min-w-0">
          <section>
            {bio ? <Markdown>{bio.body}</Markdown> : <EmptyState title="A biography has not been published yet." />}
          </section>

          <DriverStatistics personId={person.id} slug={person.slug} />

          {person.timeline.length > 0 && (
            <section>
              <SectionHeading>Career Timeline</SectionHeading>
              <ol className="border-l-4 border-red ml-1">
                {person.timeline.map((e) => (
                  <li key={e.id} className="pl-4 pb-4 relative">
                    <span className="absolute -left-[0.55rem] top-1.5 w-3 h-3 bg-paper border-2 border-ink rounded-full" aria-hidden />
                    <div className="display text-sm text-red font-semibold tracking-wider">
                      {formatPartialDate(e.date, e.datePrecision) ?? "Date unknown"} · {humanize(e.type)}
                    </div>
                    <div className="font-semibold">{e.title}</div>
                    {e.description && <p className="text-sm text-ink-2 font-serif">{e.description}</p>}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>

        <div className="space-y-6">
          <FactBox
            title="Vital Statistics"
            facts={[
              { label: "Full name", value: fullName(person) },
              { label: "Born", value: born || null },
              ...(alive ? [{ label: `Age (${u.currentYear})`, value: age !== null ? String(age) : null }] : []),
              ...(died ? [{ label: "Died", value: died }] : []),
              { label: "Hometown", value: person.hometown },
              { label: "Nationality", value: person.nationality },
            ]}
          />
          {person.ownerships.length > 0 && (
            <FactBox
              title="Team Ownership"
              facts={person.ownerships.map((o) => ({
                label: `${formatPartialDate(o.startDate, o.startPrecision, "short") ?? "?"}–${
                  o.endDate && o.endDate <= u.currentDate ? formatPartialDate(o.endDate, o.endPrecision, "short") : ""
                }`,
                value: (
                  <Link className="link" href={`/teams/${o.team.slug}`}>
                    {o.team.name}
                  </Link>
                ),
              }))}
            />
          )}
        </div>
      </div>
    </>
  );
}
