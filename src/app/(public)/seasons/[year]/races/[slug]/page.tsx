import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { EmptyState } from "@/components/ui/EmptyState";
import { FactBox } from "@/components/ui/FactBox";
import { Markdown } from "@/components/ui/Markdown";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { fmtDecimal, fmtDuration, fmtInt, fmtMiles, fmtMoney, humanize } from "@/lib/format";
import { findRedirect, publishedContent } from "@/lib/queries/public";
import { raceIsPast, visible } from "@/lib/queries/visibility";
import { getUniverse } from "@/lib/universe";

type Props = { params: Promise<{ year: string; slug: string }> };

async function load(yearParam: string, slug: string) {
  const year = Number(yearParam);
  if (!Number.isInteger(year)) return null;
  const u = await getUniverse();
  const race = await db.race.findFirst({
    where: { ...visible.race(u), slug, season: { ...visible.season(u), year } },
    include: {
      season: { select: { id: true, year: true } },
      track: true,
      layout: true,
      _count: { select: { entries: true } },
    },
  });
  return { u, race, year };
}

export async function generateMetadata({ params }: Props) {
  const { year, slug } = await params;
  const r = await load(year, slug);
  return { title: r?.race ? `${r.race.name} (${year})` : "Race" };
}

export default async function RacePage({ params }: Props) {
  const { year, slug } = await params;
  const loaded = await load(year, slug);
  if (!loaded) notFound();
  const { u, race } = loaded;
  if (!race) {
    const season = await db.season.findFirst({ where: { year: Number(year), series: { isPremier: true } }, select: { id: true } });
    const redirect = season ? await findRedirect("Race", `${season.id}:${slug}`) : null;
    if (redirect) {
      const target = await db.race.findUnique({ where: { id: redirect.entityId }, select: { slug: true, season: { select: { year: true } } } });
      if (target) permanentRedirect(`/seasons/${target.season.year}/races/${target.slug}`);
    }
    notFound();
  }

  const recap = await publishedContent(u, { kind: "RACE_RECAP", raceId: race.id });
  const past = raceIsPast(race.date, u);
  const [prev, next] = await Promise.all([
    db.race.findFirst({ where: { seasonId: race.seasonId, sequence: { lt: race.sequence } }, orderBy: { sequence: "desc" }, select: { name: true, slug: true } }),
    db.race.findFirst({ where: { seasonId: race.seasonId, sequence: { gt: race.sequence } }, orderBy: { sequence: "asc" }, select: { name: true, slug: true } }),
  ]);
  const location = [race.track.city, race.track.state].filter(Boolean).join(", ");

  return (
    <>
      <nav className="display text-sm tracking-wider flex justify-between gap-4 mb-2 text-ink-3">
        <span>{prev && <Link className="hover:text-red" href={`/seasons/${year}/races/${prev.slug}`}>← {prev.name}</Link>}</span>
        <Link className="hover:text-red" href={`/seasons/${year}`}>{year} Season</Link>
        <span>{next && <Link className="hover:text-red" href={`/seasons/${year}/races/${next.slug}`}>{next.name} →</Link>}</span>
      </nav>
      <SectionHeading
        as="h1"
        kicker={`${race.round ? `Round ${race.round}` : humanize(race.type)} · ${formatPartialDate(race.date, race.datePrecision) ?? "Date unknown"}`}
      >
        {race.name}
      </SectionHeading>
      <p className="-mt-1 mb-6 display tracking-wider text-ink-2">
        <Link className="link" href={`/tracks/${race.track.slug}`}>{race.track.name}</Link>
        {location && <span className="text-ink-3"> · {location}</span>}
      </p>

      <div className="grid gap-8 lg:grid-cols-[1fr_19rem]">
        <div className="space-y-8 min-w-0">
          {recap && (
            <section>
              <Markdown>{recap.body}</Markdown>
            </section>
          )}
          <section>
            <SectionHeading>Official Results</SectionHeading>
            {!past ? (
              <EmptyState title="This race has not yet been run." />
            ) : race.status === "CANCELLED" ? (
              <EmptyState title="This race was cancelled." />
            ) : (
              <EmptyState title="Official results for this race have not been entered into the archive yet." />
            )}
          </section>
        </div>

        <FactBox
          title="Race Facts"
          facts={[
            { label: "Date", value: formatPartialDate(race.date, race.datePrecision) },
            { label: "Track", value: race.layout ? `${race.track.name} (${race.layout.name})` : race.track.name },
            { label: "Track length", value: fmtMiles(race.layout?.lengthMiles) },
            { label: "Surface", value: race.layout && race.layout.surface !== "UNKNOWN" ? humanize(race.layout.surface) : null },
            { label: "Scheduled", value: race.scheduledLaps ? `${fmtInt(race.scheduledLaps)} laps${race.scheduledDistanceMiles ? `, ${fmtMiles(race.scheduledDistanceMiles)}` : ""}` : fmtMiles(race.scheduledDistanceMiles) },
            ...(past
              ? [
                  { label: "Completed", value: race.actualLaps !== null ? `${fmtInt(race.actualLaps)} laps${race.actualDistanceMiles ? `, ${fmtMiles(race.actualDistanceMiles)}` : ""}` : null },
                  ...(race.shortenedReason ? [{ label: "Shortened", value: race.shortenedReason }] : []),
                  { label: "Cautions", value: race.cautions !== null ? `${fmtInt(race.cautions)}${race.cautionLaps !== null ? ` for ${fmtInt(race.cautionLaps)} laps` : ""}` : null },
                  { label: "Lead changes", value: race.leadChanges !== null ? `${fmtInt(race.leadChanges)}${race.leaders !== null ? ` among ${fmtInt(race.leaders)} drivers` : ""}` : null },
                  { label: "Margin", value: race.marginOfVictory },
                  { label: "Avg. speed", value: race.averageSpeedMph ? `${fmtDecimal(race.averageSpeedMph)} mph` : null },
                  { label: "Time of race", value: fmtDuration(race.durationSeconds) },
                  { label: "Attendance", value: fmtInt(race.attendance) },
                  { label: "Purse", value: fmtMoney(race.totalPurse) },
                  { label: "Weather", value: race.weather },
                ]
              : []),
          ]}
        />
      </div>
    </>
  );
}
