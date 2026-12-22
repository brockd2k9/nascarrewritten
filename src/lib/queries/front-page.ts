import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { loadTimeline, type TimelineItem } from "@/editorial/timeline";
import { db } from "@/lib/db";
import { parts } from "@/lib/dates";
import { displayName } from "@/lib/format";
import type { Universe } from "@/lib/universe";
import { articleWhere, DOC_INCLUDE, fillArticlePictures, mediaVisible, photosFor, renderDocuments, toPhoto, type Photo, type RenderedDocument } from "./editorial";
import { visible } from "./visibility";

/**
 * The front page. Each module takes what an administrator placed on the
 * Front Page screen first and, where nothing is placed, fills itself from the
 * archive. A module with nothing to show is omitted rather than left blank.
 * Every figure shown comes from the statistics engine.
 */

export type LinkedDoc = RenderedDocument & { href: string | null };

const DOC_LINK_INCLUDE = {
  ...DOC_INCLUDE,
  race: { select: { slug: true, season: { select: { year: true } } } },
  season: { select: { year: true } },
  person: { select: { slug: true } },
  team: { select: { slug: true } },
  track: { select: { slug: true } },
  manufacturer: { select: { slug: true } },
} as const;
type DocLinkRow = Prisma.ContentDocumentGetPayload<{ include: typeof DOC_LINK_INCLUDE }>;

export function documentHref(d: DocLinkRow | (Partial<DocLinkRow> & { kind: string; slug: string | null })): string | null {
  switch (d.kind) {
    case "ARTICLE":
      return d.slug ? `/news/${d.slug}` : null;
    case "RACE_RECAP":
      return d.race ? `/seasons/${d.race.season.year}/races/${d.race.slug}` : null;
    case "SEASON_SUMMARY":
      return d.season ? `/seasons/${d.season.year}` : null;
    case "BIOGRAPHY":
      return d.person ? `/drivers/${d.person.slug}` : null;
    case "TEAM_HISTORY":
      return d.team ? `/teams/${d.team.slug}` : null;
    case "TRACK_HISTORY":
      return d.track ? `/tracks/${d.track.slug}` : null;
    case "MANUFACTURER_HISTORY":
      return d.manufacturer ? `/manufacturers/${d.manufacturer.slug}` : null;
    default:
      return null;
  }
}

export async function linkedDocs(u: Universe, where: Prisma.ContentDocumentWhereInput, opts: { take?: number; orderIds?: string[] } = {}): Promise<LinkedDoc[]> {
  const rows = await db.contentDocument.findMany({
    where: { AND: [visible.content(u), where] },
    orderBy: [{ inUniverseDate: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
    take: opts.take,
    include: DOC_LINK_INCLUDE,
  });
  if (opts.orderIds) rows.sort((a, b) => opts.orderIds!.indexOf(a.id) - opts.orderIds!.indexOf(b.id));
  const rendered = await renderDocuments(u, rows);
  const leads = await db.mediaLink.findMany({ where: { documentId: { in: rows.map((r) => r.id) }, role: "PRIMARY", media: mediaVisible(u) }, include: { media: true } });
  const out = rendered.map((r) => {
    const row = rows.find((x) => x.id === r.id)!;
    const l = leads.find((x) => x.documentId === r.id);
    return { ...r, lead: l ? toPhoto(l.media, "PRIMARY", l.caption) : null, href: documentHref(row) };
  });
  return fillArticlePictures(u, out);
}

const SLOT_INCLUDE = {
  media: true,
  person: { select: { id: true, slug: true, firstName: true, lastName: true, suffix: true, nickname: true, isPublic: true, birthDate: true } },
  race: { select: { id: true, slug: true, name: true, date: true, datePrecision: true, season: { select: { year: true } }, track: { select: { name: true } } } },
  season: { select: { id: true, year: true } },
  team: { select: { id: true, slug: true, name: true, foundedYear: true } },
  track: { select: { id: true, slug: true, name: true, openedYear: true } },
} as const;

export interface Spotlight {
  name: string;
  href: string;
  headline: string | null;
  blurb: string | null;
  photo: Photo | null;
  career: { starts: number; wins: number; poles: number; top5: number; titles: number } | null;
  bio: LinkedDoc | null;
}

export interface RaceFeature {
  name: string;
  year: number;
  href: string;
  track: string;
  date: Date | null;
  datePrecision: string;
  headline: string | null;
  blurb: string | null;
  recap: LinkedDoc | null;
  winner: { name: string; href: string } | null;
}

export interface PhotoFeature {
  photo: Photo;
  headline: string | null;
  blurb: string | null;
  href: string | null;
}

export interface FrontPage {
  stories: LinkedDoc[];
  spotlight: Spotlight | null;
  raceOfWeek: RaceFeature | null;
  thisWeek: { id: string; name: string; slug: string; date: Date; year: number; track: string }[];
  photo: PhotoFeature | null;
  retrospectives: { label: string; doc: LinkedDoc }[];
  championships: { docs: LinkedDoc[]; champions: TimelineItem[] };
  rivalries: { docs: LinkedDoc[]; events: TimelineItem[] };
}

export async function loadFrontPage(u: Universe): Promise<FrontPage> {
  const slots = await db.featureSlot.findMany({ orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }], include: SLOT_INCLUDE });
  const of = (k: string) => slots.filter((s) => s.kind === k);
  const personOk = (p: { isPublic: boolean; birthDate: Date | null } | null) => !!p && p.isPublic && (!p.birthDate || p.birthDate <= u.currentDate);
  const mediaOk = (m: { isPublic: boolean; year: number | null } | null) => !!m && m.isPublic && (m.year === null || m.year <= u.currentYear);

  // ── Featured stories: placed stories, then flagged ones, then the latest articles.
  const placed = of("FEATURED_STORY").map((s) => s.documentId).filter((x): x is string => !!x);
  const storyPool = [
    ...(placed.length ? await linkedDocs(u, { id: { in: placed } }, { orderIds: placed }) : []),
    ...(await linkedDocs(u, { featured: true }, { take: 6 })),
    ...(await linkedDocs(u, articleWhere(u), { take: 6 })),
  ];
  const stories = storyPool.filter((d, n) => d.href && storyPool.findIndex((x) => x.id === d.id) === n).slice(0, 4);

  // ── Driver spotlight: a placed driver, else a driver with a published biography, changed weekly.
  let spotlight: Spotlight | null = null;
  const spotSlot = of("DRIVER_SPOTLIGHT").find((s) => personOk(s.person));
  let spotPerson = spotSlot?.person ?? null;
  if (!spotPerson) {
    const withBio = await db.person.findMany({
      where: { ...visible.person(u), content: { some: { kind: "BIOGRAPHY", ...visible.content(u) } } },
      select: SLOT_INCLUDE.person.select,
      orderBy: { lastName: "asc" },
    });
    const week = Math.floor(u.currentDate.getTime() / (7 * 86_400_000));
    spotPerson = withBio[week % Math.max(1, withBio.length)] ?? null;
  }
  if (spotPerson) {
    const series = await db.series.findFirst({ where: { isPremier: true }, select: { id: true } });
    const [career, titles, portrait, bio] = await Promise.all([
      db.statLine.findFirst({ where: { scope: "CAREER", subjectType: "DRIVER", subjectId: spotPerson.id, seriesId: series?.id ?? "-" } }),
      championshipCount(u, spotPerson.id),
      photosFor(u, { personId: spotPerson.id }),
      linkedDocs(u, { kind: "BIOGRAPHY", personId: spotPerson.id }, { take: 1 }),
    ]);
    const slotPhoto = spotSlot?.media && mediaOk(spotSlot.media) ? toPhoto(spotSlot.media, "PRIMARY") : null;
    spotlight = {
      name: displayName(spotPerson),
      href: `/drivers/${spotPerson.slug}`,
      headline: spotSlot?.headline ?? null,
      blurb: spotSlot?.blurb ?? null,
      photo: slotPhoto ?? portrait.find((p) => p.role === "PRIMARY") ?? portrait[0] ?? null,
      career: career ? { starts: career.starts, wins: career.wins, poles: career.poles, top5: career.top5, titles } : null,
      bio: bio[0] ?? null,
    };
  }

  // ── This week in history, and the race of the week drawn from it.
  const today = parts(u.currentDate);
  const doy = (m: number, d: number) => Date.UTC(2000, m, d) / 86_400_000;
  const todayDoy = doy(today.m, today.day);
  const dated = await db.race.findMany({
    where: { ...visible.race(u), date: { not: null, lt: u.currentDate }, datePrecision: "DAY" },
    select: { id: true, name: true, slug: true, date: true, season: { select: { year: true } }, track: { select: { name: true } } },
  });
  const thisWeek = dated
    .filter((r) => {
      const p = parts(r.date!);
      const diff = Math.abs(doy(p.m, p.day) - todayDoy);
      return Math.min(diff, 366 - diff) <= 3 && p.y < today.y;
    })
    .sort((a, b) => a.date!.getTime() - b.date!.getTime())
    .map((r) => ({ id: r.id, name: r.name, slug: r.slug, date: r.date!, year: r.season.year, track: r.track.name }));

  let raceOfWeek: RaceFeature | null = null;
  const raceSlot = of("RACE_OF_THE_WEEK").find((s) => s.race && s.race.season.year <= u.currentYear && (!s.race.date || s.race.date < u.currentDate));
  let raceId = raceSlot?.race?.id ?? null;
  if (!raceId && thisWeek.length) {
    const recapped = await db.contentDocument.findMany({ where: { kind: "RACE_RECAP", raceId: { in: thisWeek.map((r) => r.id) }, ...visible.content(u) }, select: { raceId: true } });
    raceId = (thisWeek.find((r) => recapped.some((x) => x.raceId === r.id)) ?? thisWeek[thisWeek.length - 1])!.id;
  }
  if (raceId) {
    const race = await db.race.findUniqueOrThrow({
      where: { id: raceId },
      select: {
        id: true, name: true, slug: true, date: true, datePrecision: true, resultsState: true,
        season: { select: { year: true } },
        track: { select: { name: true } },
        entries: { where: { finishPosition: 1 }, take: 1, select: { driver: { select: { slug: true, firstName: true, lastName: true, suffix: true, nickname: true, isPublic: true, birthDate: true } } } },
      },
    });
    const [recap] = await linkedDocs(u, { kind: "RACE_RECAP", raceId }, { take: 1 });
    const w = race.resultsState === "PUBLISHED" ? race.entries[0]?.driver : null;
    raceOfWeek = {
      name: race.name,
      year: race.season.year,
      href: `/seasons/${race.season.year}/races/${race.slug}`,
      track: race.track.name,
      date: race.date,
      datePrecision: race.datePrecision,
      headline: raceSlot?.headline ?? null,
      blurb: raceSlot?.blurb ?? null,
      recap: recap ?? null,
      winner: w && personOk(w) ? { name: displayName(w), href: `/drivers/${w.slug}` } : null,
    };
  }

  // ── Photo feature: a placed photograph, else the most recent public photograph with a caption.
  let photo: PhotoFeature | null = null;
  const photoSlot = of("PHOTO_FEATURE").find((s) => mediaOk(s.media));
  if (photoSlot?.media) {
    const href = photoSlot.person ? `/drivers/${photoSlot.person.slug}` : photoSlot.race ? `/seasons/${photoSlot.race.season.year}/races/${photoSlot.race.slug}` : photoSlot.team ? `/teams/${photoSlot.team.slug}` : photoSlot.track ? `/tracks/${photoSlot.track.slug}` : photoSlot.season ? `/seasons/${photoSlot.season.year}` : null;
    photo = { photo: toPhoto(photoSlot.media, "PRIMARY"), headline: photoSlot.headline, blurb: photoSlot.blurb, href };
  } else {
    const m = await db.mediaAsset.findFirst({ where: { ...mediaVisible(u), kind: { in: ["RACE_PHOTO", "VICTORY_LANE", "TRACK_PHOTO", "TEAM_PHOTO", "EDITORIAL"] }, caption: { not: null }, links: { some: {} } }, orderBy: [{ year: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }] });
    if (m) photo = { photo: toPhoto(m, "PRIMARY"), headline: null, blurb: null, href: null };
  }

  // ── Season retrospectives: placed seasons, else the summaries of ten, twenty, thirty… years ago.
  const retrospectives: { label: string; doc: LinkedDoc }[] = [];
  const retroSeasons = of("SEASON_RETROSPECTIVE").map((s) => s.season?.id ?? s.documentId).filter((x): x is string => !!x);
  if (retroSeasons.length) {
    const docs = await linkedDocs(u, { OR: [{ kind: "SEASON_SUMMARY", seasonId: { in: retroSeasons } }, { id: { in: retroSeasons } }] });
    for (const d of docs) retrospectives.push({ label: "Retrospective", doc: d });
  } else {
    const years = [10, 20, 30, 40].map((n) => u.lastCompletedYear - n + 1).filter((y) => y >= 1948);
    const docs = await linkedDocs(u, { kind: "SEASON_SUMMARY", season: { year: { in: years }, series: { isPremier: true } } });
    for (const d of docs) {
      const y = Number(d.href?.split("/").pop());
      retrospectives.push({ label: `${u.currentYear - y} years ago`, doc: d });
    }
    if (!retrospectives.length) {
      for (const d of await linkedDocs(u, { tags: { has: "retrospective" } }, { take: 3 })) retrospectives.push({ label: "Retrospective", doc: d });
    }
  }

  // ── Championship features: placed stories, else championship articles; with the roll of recent champions.
  const champIds = of("CHAMPIONSHIP_FEATURE").map((s) => s.documentId).filter((x): x is string => !!x);
  const champDocs = champIds.length
    ? await linkedDocs(u, { id: { in: champIds } }, { orderIds: champIds })
    : await linkedDocs(u, { kind: "ARTICLE", category: "CHAMPIONSHIP_UPDATE" }, { take: 2 });
  const champions = (await loadTimeline(u, { category: "CHAMPIONSHIP", detail: 1, yearFrom: u.lastCompletedYear - 4 })).sort((a, b) => b.year - a.year);

  // ── Rivalries: placed stories, else stories tagged "rivalry", with recorded rivalry events.
  const rivalIds = of("RIVALRY").map((s) => s.documentId).filter((x): x is string => !!x);
  const rivalDocs = rivalIds.length ? await linkedDocs(u, { id: { in: rivalIds } }, { orderIds: rivalIds }) : await linkedDocs(u, { tags: { has: "rivalry" } }, { take: 3 });
  const rivalEvents = (await loadTimeline(u, { category: "RIVALRY", detail: 3 })).slice(-4).reverse();

  return {
    stories,
    spotlight,
    raceOfWeek,
    thisWeek,
    photo,
    retrospectives: retrospectives.slice(0, 3),
    championships: { docs: champDocs.filter((d) => d.href), champions },
    rivalries: { docs: rivalDocs.filter((d) => d.href), events: rivalEvents },
  };
}

async function championshipCount(u: Universe, personId: string): Promise<number> {
  const seasons = await db.season.findMany({ where: { ...visible.season(u), status: "COMPLETE" }, select: { id: true } });
  return db.standingsRow.count({ where: { seasonId: { in: seasons.map((s) => s.id) }, driverId: personId, championship: "DRIVER", isFinal: true, position: 1 } });
}
