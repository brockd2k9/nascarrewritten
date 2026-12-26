import { getAllSeries } from "@/lib/queries/public";
import { notFound, permanentRedirect } from "next/navigation";
import { EmptyState } from "@/components/ui/EmptyState";
import { FactBox } from "@/components/ui/FactBox";
import { ProfilePicture } from "@/components/public/ProfilePicture";
import { EditorialDoc, PhotoGallery } from "@/components/public/EditorialDoc";
import { TimelineList } from "@/components/public/TimelineList";
import { loadTimeline } from "@/editorial/timeline";
import { photosFor } from "@/lib/queries/editorial";
import { CrownJewelStatistics } from "@/components/public/CrownJewelStatistics";
import { SubjectStatistics } from "@/components/public/SubjectStatistics";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Val } from "@/components/ui/Val";
import { db } from "@/lib/db";
import { yearRange } from "@/lib/format";
import { findRedirect, publishedContent } from "@/lib/queries/public";
import { getUniverse } from "@/lib/universe";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const m = await db.manufacturer.findUnique({ where: { slug }, select: { name: true } });
  return { title: m?.name ?? "Manufacturer" };
}

export default async function ManufacturerPage({ params }: Props) {
  const { slug } = await params;
  const u = await getUniverse();
  const make = await db.manufacturer.findUnique({
    where: { slug },
    include: {
      models: {
        where: { OR: [{ firstYear: null }, { firstYear: { lte: u.currentYear } }] },
        orderBy: [{ firstYear: { sort: "asc", nulls: "last" } }, { name: "asc" }],
      },
    },
  });
  if (!make) {
    const r = await findRedirect("Manufacturer", slug);
    if (r) {
      const m = await db.manufacturer.findUnique({ where: { id: r.entityId }, select: { slug: true } });
      if (m) permanentRedirect(`/manufacturers/${m.slug}`);
    }
    notFound();
  }
  const [history, timeline, photos] = await Promise.all([
    publishedContent(u, { kind: "MANUFACTURER_HISTORY", manufacturerId: make.id }),
    loadTimeline(u, { manufacturerId: make.id }),
    photosFor(u, { manufacturerId: make.id }),
  ]);
  const makeTimeline = timeline.filter((e) => e.category !== "MAJOR_VICTORY" || e.source === "curated");

  return (
    <>
      <SectionHeading as="h1" kicker="Manufacturer">{make.name}</SectionHeading>
      <div className="grid gap-8 lg:grid-cols-[1fr_19rem]">
        <div className="space-y-8 min-w-0">
          {history ? <EditorialDoc doc={history} /> : <EmptyState title="A manufacturer history has not been published yet." />}
          {(await getAllSeries()).map((s) => (
            <SubjectStatistics key={s.id} subjectType="MANUFACTURER" subjectId={make.id} series={s} />
          ))}
          <CrownJewelStatistics subject="manufacturerId" id={make.id} />
          <section>
            <SectionHeading>Models</SectionHeading>
            {make.models.length === 0 ? (
              <EmptyState title="No models on file." />
            ) : (
              <table className="agate max-w-xl">
                <thead><tr><th>Model</th><th>Years raced</th></tr></thead>
                <tbody>
                  {make.models.map((m) => (
                    <tr key={m.id}>
                      <td className="font-semibold">{m.name}</td>
                      <td className="num"><Val v={yearRange(m.firstYear, m.lastYear && m.lastYear <= u.currentYear ? m.lastYear : null)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          {makeTimeline.length > 0 && (
            <section>
              <SectionHeading>Timeline</SectionHeading>
              <TimelineList items={makeTimeline} />
            </section>
          )}
          <PhotoGallery photos={photos.filter((p) => p.role !== "PRIMARY")} />
        </div>
        <div className="space-y-6">
          <ProfilePicture photo={photos.find((p) => p.role === "PRIMARY")} name={make.name} kind="make" size="lg" />
          <FactBox title="Make Facts" facts={[{ label: "Country", value: make.country }]} />
        </div>
      </div>
    </>
  );
}
