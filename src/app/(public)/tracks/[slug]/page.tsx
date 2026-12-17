import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { EmptyState } from "@/components/ui/EmptyState";
import { FactBox } from "@/components/ui/FactBox";
import { Markdown } from "@/components/ui/Markdown";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Val } from "@/components/ui/Val";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { fmtMiles, humanize, yearRange } from "@/lib/format";
import { findRedirect, publishedContent } from "@/lib/queries/public";
import { visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const t = await db.track.findUnique({ where: { slug }, select: { name: true } });
  return { title: t?.name ?? "Track" };
}

export default async function TrackPage({ params }: Props) {
  const { slug } = await params;
  const u = await getUniverse();
  const track = await db.track.findFirst({
    where: { ...visible.track(u), slug },
    include: {
      names: { where: visible.startedBy(u), orderBy: { startYear: "asc" } },
      layouts: { where: { OR: [{ validFrom: null }, { validFrom: { lte: u.currentYear } }] }, orderBy: { validFrom: "asc" } },
      races: {
        where: visible.race(u),
        orderBy: [{ season: { year: "asc" } }, { sequence: "asc" }],
        include: { season: { select: { year: true } }, layout: { select: { name: true } } },
      },
    },
  });
  if (!track) {
    const r = await findRedirect("Track", slug);
    if (r) {
      const t = await db.track.findUnique({ where: { id: r.entityId }, select: { slug: true } });
      if (t) permanentRedirect(`/tracks/${t.slug}`);
    }
    notFound();
  }
  const history = await publishedContent(u, { kind: "TRACK_HISTORY", trackId: track.id });
  const closed = track.closedYear && track.closedYear <= u.currentYear ? track.closedYear : null;

  return (
    <>
      <SectionHeading as="h1" kicker={[track.city, track.state].filter(Boolean).join(", ") || "Track"}>{track.name}</SectionHeading>
      <div className="grid gap-8 lg:grid-cols-[1fr_19rem]">
        <div className="space-y-8 min-w-0">
          {history ? <Markdown>{history.body}</Markdown> : <EmptyState title="A track history has not been published yet." />}

          <section>
            <SectionHeading>Configurations</SectionHeading>
            {track.layouts.length === 0 ? (
              <EmptyState title="No track configurations on file." />
            ) : (
              <table className="agate">
                <thead><tr><th>Layout</th><th className="r">Length</th><th>Surface</th><th>Shape</th><th>Banking</th><th>Years</th></tr></thead>
                <tbody>
                  {track.layouts.map((l) => (
                    <tr key={l.id}>
                      <td className="font-semibold">{l.name}</td>
                      <td className="r"><Val v={fmtMiles(l.lengthMiles)} /></td>
                      <td><Val v={l.surface === "UNKNOWN" ? null : humanize(l.surface)} /></td>
                      <td><Val v={l.shape === "UNKNOWN" ? null : humanize(l.shape)} /></td>
                      <td><Val v={l.banking} /></td>
                      <td className="num"><Val v={yearRange(l.validFrom, l.validTo && l.validTo <= u.currentYear ? l.validTo : null)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section>
            <SectionHeading>Races at {track.name}</SectionHeading>
            {track.races.length === 0 ? (
              <EmptyState title="No races at this track are on file yet." />
            ) : (
              <table className="agate">
                <thead><tr><th>Year</th><th>Date</th><th>Race</th><th>Layout</th></tr></thead>
                <tbody>
                  {track.races.map((r) => (
                    <tr key={r.id}>
                      <td className="num"><Link className="link" href={`/seasons/${r.season.year}`}>{r.season.year}</Link></td>
                      <td className="whitespace-nowrap"><Val v={formatPartialDate(r.date, r.datePrecision, "short")} /></td>
                      <td><Link className="link" href={`/seasons/${r.season.year}/races/${r.slug}`}>{r.name}</Link></td>
                      <td><Val v={r.layout?.name} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
        <FactBox
          title="Track Facts"
          facts={[
            { label: "Location", value: [track.city, track.state, track.country !== "USA" ? track.country : null].filter(Boolean).join(", ") || null },
            { label: "Opened", value: track.openedYear ? String(track.openedYear) : null },
            ...(closed ? [{ label: "Closed", value: String(closed) }] : []),
            ...(track.names.length > 0
              ? [{ label: "Names", value: track.names.map((n) => `${n.name}${yearRange(n.startYear, n.endYear) ? ` (${yearRange(n.startYear, n.endYear)})` : ""}`).join("; ") }]
              : []),
          ]}
        />
      </div>
    </>
  );
}
