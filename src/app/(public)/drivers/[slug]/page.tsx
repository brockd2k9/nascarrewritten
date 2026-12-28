import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { CrownJewelStatistics } from "@/components/public/CrownJewelStatistics";
import { DriverStatistics } from "@/components/public/DriverStatistics";
import { EmptyState } from "@/components/ui/EmptyState";
import { FactBox } from "@/components/ui/FactBox";
import { ArticleHeadlines } from "@/components/public/ArticleHeadlines";
import { ProfilePicture } from "@/components/public/ProfilePicture";
import { EditorialDoc, PhotoGallery } from "@/components/public/EditorialDoc";
import { TimelineList } from "@/components/public/TimelineList";
import { loadTimeline } from "@/editorial/timeline";
import { articlesAbout, photosFor } from "@/lib/queries/editorial";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { db } from "@/lib/db";
import { chiefCareers } from "@/domain/crew-chiefs";
import { ageOn, formatPartialDate } from "@/lib/dates";
import { displayName, fullName, humanize } from "@/lib/format";
import { findRedirect, getAllSeries, publishedContent } from "@/lib/queries/public";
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

  const [bio, timeline, photos, articles, chiefJobs, allSeries] = await Promise.all([
    publishedContent(u, { kind: "BIOGRAPHY", personId: person.id }),
    loadTimeline(u, { personId: person.id }),
    photosFor(u, { personId: person.id }),
    articlesAbout(u, { personId: person.id }),
    chiefCareers(db, [person.id]),
    getAllSeries(),
  ]);
  const portrait = photos.find((p) => p.role === "PRIMARY") ?? null;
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
            {bio ? <EditorialDoc doc={bio} /> : <EmptyState title="A biography has not been published yet." />}
          </section>

          {/* One section per series: a Grand National career is never added to a Cup career. */}
          {allSeries.map((s) => (
            <DriverStatistics key={s.id} personId={person.id} slug={person.slug} series={s} showEmpty={s.isPremier} />
          ))}
          <CrownJewelStatistics subject="driverId" id={person.id} />

          {chiefJobs.length > 0 && (
            <section>
              <SectionHeading>Crew Chief Career</SectionHeading>
              <div className="overflow-x-auto">
                <table className="agate">
                  <thead><tr><th>Seasons</th><th>Team</th><th className="num">Starts</th><th className="num">Wins</th><th className="num">Top 5</th></tr></thead>
                  <tbody>
                    {chiefJobs.map((j) => (
                      <tr key={j.tenureId}>
                        <td className="num">{j.from === j.to ? j.from : `${j.from}–${j.to}`}</td>
                        <td><Link className="link" href={`/teams/${j.team.slug}`}>{j.team.name}</Link></td>
                        <td className="num">{j.starts}</td><td className="num">{j.wins}</td><td className="num">{j.top5}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {timeline.length > 0 && (
            <section>
              <SectionHeading>Career Timeline</SectionHeading>
              <TimelineList items={timeline} />
            </section>
          )}

          {articles.length > 0 && (
            <section>
              <SectionHeading>From the News Archive</SectionHeading>
              <ArticleHeadlines articles={articles} />
            </section>
          )}

          <PhotoGallery photos={photos.filter((p) => p !== portrait)} />
        </div>

        <div className="space-y-6">
          <ProfilePicture photo={portrait} name={displayName(person)} kind="driver" size="lg" />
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
