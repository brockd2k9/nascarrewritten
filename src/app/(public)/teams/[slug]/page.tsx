import { getAllSeries } from "@/lib/queries/public";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { EmptyState } from "@/components/ui/EmptyState";
import { FactBox } from "@/components/ui/FactBox";
import { ArticleHeadlines } from "@/components/public/ArticleHeadlines";
import { ProfilePicture } from "@/components/public/ProfilePicture";
import { EditorialDoc, PhotoGallery } from "@/components/public/EditorialDoc";
import { TimelineList } from "@/components/public/TimelineList";
import { loadTimeline } from "@/editorial/timeline";
import { articlesAbout, photosFor, teamLineups } from "@/lib/queries/editorial";
import { CrownJewelStatistics } from "@/components/public/CrownJewelStatistics";
import { SubjectStatistics } from "@/components/public/SubjectStatistics";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { displayName, humanize, yearRange } from "@/lib/format";
import { findRedirect, publishedContent } from "@/lib/queries/public";
import { visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const t = await db.team.findUnique({ where: { slug }, select: { name: true } });
  return { title: t?.name ?? "Team" };
}

export default async function TeamPage({ params }: Props) {
  const { slug } = await params;
  const u = await getUniverse();
  const team = await db.team.findFirst({
    where: { ...visible.team(u), slug },
    include: {
      names: { where: visible.startedBy(u), orderBy: { startYear: "asc" } },
      ownerships: {
        where: { OR: [{ startDate: null }, { startDate: { lte: u.currentDate } }], person: visible.person(u) },
        include: { person: { select: { slug: true, firstName: true, lastName: true, suffix: true } } },
        orderBy: { startDate: "asc" },
      },
    },
  });
  if (!team) {
    const r = await findRedirect("Team", slug);
    if (r) {
      const t = await db.team.findUnique({ where: { id: r.entityId }, select: { slug: true } });
      if (t) permanentRedirect(`/teams/${t.slug}`);
    }
    notFound();
  }
  const [history, lineups, timeline, photos, articles] = await Promise.all([
    publishedContent(u, { kind: "TEAM_HISTORY", teamId: team.id }),
    teamLineups(u, team.id),
    loadTimeline(u, { teamId: team.id }),
    photosFor(u, { teamId: team.id }),
    articlesAbout(u, { teamId: team.id }),
  ]);
  const closed = team.closedYear && team.closedYear <= u.currentYear ? team.closedYear : null;

  return (
    <>
      <SectionHeading as="h1" kicker="Team">{team.name}</SectionHeading>
      <div className="grid gap-8 lg:grid-cols-[1fr_19rem]">
        <div className="space-y-8 min-w-0">
          {history ? <EditorialDoc doc={history} /> : <EmptyState title="A team history has not been published yet." />}
          {(await getAllSeries()).map((s) => (
            <SubjectStatistics key={s.id} subjectType="TEAM" subjectId={team.id} series={s} />
          ))}
          <CrownJewelStatistics subject="teamId" id={team.id} />
          {lineups.length > 0 && (
            <section>
              <SectionHeading>Season-by-Season Lineups</SectionHeading>
              <table className="agate">
                <thead><tr><th>Year</th><th>Drivers (car)</th><th className="r">Starts</th><th className="r">Wins</th><th>Make</th></tr></thead>
                <tbody>
                  {lineups.map((l) => (
                    <tr key={l.year}>
                      <td><Link className="link" href={`/seasons/${l.year}`}>{l.year}</Link></td>
                      <td>
                        {l.drivers.map((d, n) => (
                          <span key={n}>
                            {n > 0 && ", "}
                            {d.slug ? <Link className="link" href={`/drivers/${d.slug}`}>{d.name}</Link> : d.name}
                            {d.cars.size > 0 && <span className="text-ink-3"> (#{[...d.cars].join(", #")})</span>}
                          </span>
                        ))}
                      </td>
                      <td className="r num">{l.starts}</td>
                      <td className="r num">{l.wins}</td>
                      <td className="text-xs">{l.makes.map((m) => m.name).join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          {team.ownerships.length > 0 && (
            <section>
              <SectionHeading>Ownership</SectionHeading>
              <table className="agate">
                <thead><tr><th>Owner</th><th>Role</th><th>From</th><th>To</th></tr></thead>
                <tbody>
                  {team.ownerships.map((o) => (
                    <tr key={o.id}>
                      <td><Link className="link" href={`/drivers/${o.person.slug}`}>{displayName(o.person)}</Link></td>
                      <td>{humanize(o.role)}</td>
                      <td>{formatPartialDate(o.startDate, o.startPrecision, "short") ?? "—"}</td>
                      <td>{o.endDate && o.endDate <= u.currentDate ? formatPartialDate(o.endDate, o.endPrecision, "short") : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          {timeline.length > 0 && (
            <section>
              <SectionHeading>Team Timeline</SectionHeading>
              <TimelineList items={timeline} />
            </section>
          )}
          {articles.length > 0 && (
            <section>
              <SectionHeading>From the News Archive</SectionHeading>
              <ArticleHeadlines articles={articles} />
            </section>
          )}
          <PhotoGallery photos={photos.filter((p) => p.role !== "PRIMARY")} />
        </div>
        <div className="space-y-6">
          <ProfilePicture photo={photos.find((p) => p.role === "PRIMARY")} name={team.name} kind="team" size="lg" />
        <FactBox
          title="Team Facts"
          facts={[
            { label: "Founded", value: team.foundedYear ? String(team.foundedYear) : null },
            ...(closed ? [{ label: "Closed", value: String(closed) }] : []),
            { label: "Base", value: team.baseLocation },
            ...(team.names.length > 0
              ? [{ label: "Also known as", value: team.names.map((n) => `${n.name}${yearRange(n.startYear, n.endYear) ? ` (${yearRange(n.startYear, n.endYear)})` : ""}`).join("; ") }]
              : []),
          ]}
        />
        </div>
      </div>
    </>
  );
}
