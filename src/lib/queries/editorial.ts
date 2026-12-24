import "server-only";
import { cache } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { mediaUrl, photoCredit } from "@/editorial/media-format";
import { sectionDefs, sectionsOf } from "@/editorial/sections";
import { resolveTokens } from "@/editorial/token-resolve";
import { applyTokens } from "@/editorial/tokens";
import { db } from "@/lib/db";
import { SEASON_REF, type SeriesKind } from "@/lib/series";
import type { Universe } from "@/lib/universe";
import { visible } from "./visibility";

/**
 * Published editorial content as the public site shows it: sections in
 * order, every live token replaced by the statistics engine's current value,
 * photos with their recorded credits. Nothing dated after the universe's
 * present is returned.
 */

export interface Photo {
  id: string;
  url: string;
  title: string;
  caption: string | null;
  credit: string | null;
  width: number | null;
  height: number | null;
  year: number | null;
  role: "PRIMARY" | "GALLERY";
  /** Set when an article has no photo of its own: whose picture stands in. */
  fallback?: "driver" | "site" | "builtin";
}

export interface RenderedSection {
  key: string;
  label: string;
  style?: "lede" | "list" | "aside";
  markdown: string;
}

export interface RenderedDocument {
  id: string;
  kind: string;
  title: string;
  subtitle: string | null;
  byline: string | null;
  slug: string | null;
  category: string | null;
  tags: string[];
  date: Date | null;
  publishedAt: Date | null;
  /** The whole text, tokens applied (for teasers). */
  body: string;
  sections: RenderedSection[];
  lead: Photo | null;
  gallery: Photo[];
}

export const mediaVisible = (u: Universe): Prisma.MediaAssetWhereInput => ({ isPublic: true, OR: [{ year: null }, { year: { lte: u.currentYear } }] });

type MediaRow = { id: string; slug: string; mimeType: string; title: string; caption: string | null; photographer: string | null; source: string | null; rights: string | null; width: number | null; height: number | null; year: number | null };
export function toPhoto(m: MediaRow, role: "PRIMARY" | "GALLERY", caption?: string | null): Photo {
  return { id: m.id, url: mediaUrl(m), title: m.title, caption: caption ?? m.caption, credit: photoCredit(m), width: m.width, height: m.height, year: m.year, role };
}

/** Photos placed on a page (a document, driver, race, team, track, manufacturer or season). */
export async function photosFor(u: Universe, target: Prisma.MediaLinkWhereInput): Promise<Photo[]> {
  // A driver's article picture is for articles, not the driver's own page.
  const links = await db.mediaLink.findMany({ where: { ...target, role: { in: ["PRIMARY", "GALLERY"] }, media: mediaVisible(u) }, orderBy: [{ role: "asc" }, { sortOrder: "asc" }], include: { media: true } });
  return links.map((l) => toPhoto(l.media, l.role as "PRIMARY" | "GALLERY", l.caption));
}

/**
 * Profile pictures (each page's PRIMARY image) for a list of drivers, teams,
 * tracks or manufacturers, in one query. Pages without one are absent.
 */
export async function profilePictures(u: Universe, field: "personId" | "teamId" | "trackId" | "manufacturerId", ids: string[]): Promise<Map<string, Photo>> {
  if (!ids.length) return new Map();
  const links = await db.mediaLink.findMany({ where: { [field]: { in: ids }, role: "PRIMARY", media: mediaVisible(u) }, include: { media: true } });
  return new Map(links.map((l) => [l[field]!, toPhoto(l.media, "PRIMARY", l.caption)]));
}

/** The built-in picture for an article when nothing better is set. */
export const BUILTIN_ARTICLE_PICTURE: Photo = {
  id: "builtin-article-picture",
  url: "/default-article-picture.png",
  title: "NASCAR Rewritten",
  caption: null,
  credit: null,
  width: 1600,
  height: 900,
  year: null,
  role: "PRIMARY",
  fallback: "builtin",
};

/**
 * Give every article without a lead photo a picture: its driver's article
 * picture (the driver the article is about, else the first driver linked to
 * it), else the site's default article picture, else the built-in graphic.
 * Only news articles: recaps and profiles on other pages are left as they are.
 */
export async function fillArticlePictures<T extends { id: string; kind: string; lead: Photo | null }>(u: Universe, docs: T[]): Promise<T[]> {
  const missing = docs.filter((d) => !d.lead && d.kind === "ARTICLE");
  if (!missing.length) return docs;
  const rows = await db.contentDocument.findMany({
    where: { id: { in: missing.map((d) => d.id) } },
    select: { id: true, personId: true, relations: { where: { personId: { not: null } }, orderBy: { id: "asc" }, select: { personId: true } } },
  });
  const driverOf = new Map(rows.map((r) => [r.id, r.personId ?? r.relations[0]?.personId ?? null]));
  const driverIds = [...new Set([...driverOf.values()].filter((x): x is string => !!x))];
  const [pictures, setting] = await Promise.all([
    driverIds.length
      ? db.mediaLink.findMany({ where: { role: "ARTICLE", personId: { in: driverIds }, person: { isPublic: true }, media: mediaVisible(u) }, include: { media: true } })
      : [],
    db.universeSetting.findUnique({ where: { id: 1 }, select: { defaultArticleMedia: true } }),
  ]);
  const site = setting?.defaultArticleMedia;
  const sitePhoto: Photo = site && site.isPublic && (site.year === null || site.year <= u.currentYear) ? { ...toPhoto(site, "PRIMARY"), fallback: "site" } : BUILTIN_ARTICLE_PICTURE;
  for (const d of missing) {
    const pid = driverOf.get(d.id);
    const l = pid ? pictures.find((x) => x.personId === pid) : undefined;
    d.lead = l ? { ...toPhoto(l.media, "PRIMARY", l.caption), fallback: "driver" } : sitePhoto;
  }
  return docs;
}

export const DOC_INCLUDE = { publishedRevision: { select: { body: true, sections: true, approvedAt: true } } } as const;
type DocRow = Prisma.ContentDocumentGetPayload<{ include: typeof DOC_INCLUDE }>;

/** Render several documents with one batch of token lookups. */
export async function renderDocuments(u: Universe, docs: DocRow[], opts: { photos?: boolean } = {}): Promise<RenderedDocument[]> {
  const prepared = docs
    .filter((d) => d.publishedRevision?.body.trim())
    .map((d) => ({ d, sections: sectionsOf(d.kind, d.publishedRevision!) }));
  const texts = prepared.flatMap((p) => [p.d.title, p.d.subtitle ?? "", ...Object.values(p.sections)]);
  const tokens = await resolveTokens(db, u, texts);
  const out: RenderedDocument[] = [];
  for (const { d, sections } of prepared) {
    const rendered = sectionDefs(d.kind)
      .filter((def) => sections[def.key])
      .map((def) => ({ key: def.key, label: def.label, style: def.style, markdown: applyTokens(sections[def.key]!, tokens) }));
    const photos = opts.photos ? await photosFor(u, { documentId: d.id }) : [];
    out.push({
      id: d.id,
      kind: d.kind,
      title: applyTokens(d.title, tokens).replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"),
      subtitle: d.subtitle ? applyTokens(d.subtitle, tokens).replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") : null,
      byline: d.byline,
      slug: d.slug,
      category: d.category,
      tags: d.tags,
      date: d.inUniverseDate,
      publishedAt: d.publishedRevision!.approvedAt,
      body: rendered.map((s) => s.markdown).join("\n\n"),
      sections: rendered,
      lead: photos.find((p) => p.role === "PRIMARY") ?? null,
      gallery: photos.filter((p) => p.role !== "PRIMARY"),
    });
  }
  return out;
}

/** The published document of a kind attached to an entity, rendered. */
export async function publishedDocument(u: Universe, where: Prisma.ContentDocumentWhereInput): Promise<RenderedDocument | null> {
  const doc = await db.contentDocument.findFirst({ where: { AND: [where, visible.content(u)] }, include: DOC_INCLUDE });
  if (!doc) return null;
  return (await renderDocuments(u, [doc], { photos: true }))[0] ?? null;
}

// ── News archive ──

export const ARTICLE_CATEGORIES = [
  "RACE_REPORT",
  "DRIVER_NEWS",
  "TEAM_NEWS",
  "CHAMPIONSHIP_UPDATE",
  "MANUFACTURER_NEWS",
  "TRACK_NEWS",
  "RULE_CHANGE",
  "HISTORICAL_DEVELOPMENT",
  "INTERVIEW",
  "FEATURE",
] as const;

/** Articles readers may see: published, with a dateline on or before the universe's present. */
export function articleWhere(u: Universe): Prisma.ContentDocumentWhereInput {
  return { kind: "ARTICLE", publishedRevisionId: { not: null }, inUniverseDate: { not: null, lte: u.currentDate } };
}

export interface NewsFilter {
  category?: string | null;
  year?: number | null;
  decade?: number | null;
  q?: string | null;
  personId?: string | null;
  teamId?: string | null;
  trackId?: string | null;
  raceId?: string | null;
  seasonId?: string | null;
  manufacturerId?: string | null;
  tag?: string | null;
  page?: number;
}

export const NEWS_PAGE_SIZE = 20;

export async function listArticles(u: Universe, f: NewsFilter) {
  const and: Prisma.ContentDocumentWhereInput[] = [articleWhere(u)];
  if (f.category && (ARTICLE_CATEGORIES as readonly string[]).includes(f.category)) and.push({ category: f.category as never });
  const from = f.year ?? f.decade;
  if (from) {
    const to = f.year ? f.year : f.decade! + 9;
    and.push({ inUniverseDate: { gte: new Date(Date.UTC(from, 0, 1)), lte: new Date(Date.UTC(to, 11, 31)) } });
  }
  if (f.tag) and.push({ tags: { has: f.tag.toLowerCase() } });
  for (const k of ["personId", "teamId", "trackId", "raceId", "seasonId", "manufacturerId"] as const) {
    if (f[k]) and.push({ relations: { some: { [k]: f[k] } } });
  }
  if (f.q?.trim()) {
    const q = f.q.trim().slice(0, 100);
    and.push({ OR: [{ title: { contains: q, mode: "insensitive" } }, { subtitle: { contains: q, mode: "insensitive" } }, { publishedRevision: { body: { contains: q, mode: "insensitive" } } }] });
  }
  const where = { AND: and };
  const page = Math.max(1, f.page ?? 1);
  const [total, docs] = await Promise.all([
    db.contentDocument.count({ where }),
    db.contentDocument.findMany({ where, orderBy: [{ inUniverseDate: "desc" }, { title: "asc" }], skip: (page - 1) * NEWS_PAGE_SIZE, take: NEWS_PAGE_SIZE, include: DOC_INCLUDE }),
  ]);
  const rendered = await renderDocuments(u, docs);
  const leads = await db.mediaLink.findMany({ where: { documentId: { in: docs.map((d) => d.id) }, role: "PRIMARY", media: mediaVisible(u) }, include: { media: true } });
  for (const r of rendered) {
    const l = leads.find((x) => x.documentId === r.id);
    if (l) r.lead = toPhoto(l.media, "PRIMARY", l.caption);
  }
  await fillArticlePictures(u, rendered);
  return { total, page, pages: Math.max(1, Math.ceil(total / NEWS_PAGE_SIZE)), articles: rendered };
}

/** Years that have articles, for the archive's navigation. */
export const articleYears = cache(async (u: Universe) => {
  const rows = await db.contentDocument.findMany({ where: articleWhere(u), select: { inUniverseDate: true } });
  const count = new Map<number, number>();
  for (const r of rows) {
    const y = r.inUniverseDate!.getUTCFullYear();
    count.set(y, (count.get(y) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => a[0] - b[0]);
});

export async function articleBySlug(u: Universe, slug: string) {
  const doc = await db.contentDocument.findFirst({
    where: { AND: [articleWhere(u), { slug }] },
    include: {
      ...DOC_INCLUDE,
      relations: {
        include: {
          person: { select: { slug: true, firstName: true, lastName: true, suffix: true, isPublic: true, birthDate: true } },
          team: { select: { slug: true, name: true, foundedYear: true } },
          track: { select: { slug: true, name: true, openedYear: true } },
          manufacturer: { select: { slug: true, name: true } },
          season: SEASON_REF,
          race: { select: { slug: true, name: true, season: SEASON_REF } },
        },
      },
    },
  });
  if (!doc) return null;
  const [rendered] = await renderDocuments(u, [doc], { photos: true });
  if (rendered) await fillArticlePictures(u, [rendered]);
  return rendered ? { ...rendered, relations: doc.relations } : null;
}

/** Other articles sharing a related record, nearest in date. */
export async function relatedArticles(u: Universe, docId: string, date: Date | null, rel: Prisma.ContentRelationWhereInput[]) {
  if (!rel.length) return [];
  const docs = await db.contentDocument.findMany({
    where: { AND: [articleWhere(u), { id: { not: docId } }, { relations: { some: { OR: rel } } }] },
    orderBy: { inUniverseDate: "desc" },
    take: 30,
    select: { id: true, title: true, slug: true, inUniverseDate: true, category: true },
  });
  const t = date?.getTime() ?? 0;
  return docs.sort((a, b) => Math.abs(a.inUniverseDate!.getTime() - t) - Math.abs(b.inUniverseDate!.getTime() - t)).slice(0, 6);
}

/** Article headlines that concern a record (for driver, race, team and track pages). */
export async function articlesAbout(u: Universe, rel: Prisma.ContentRelationWhereInput, take = 8) {
  return db.contentDocument.findMany({
    where: { AND: [articleWhere(u), { relations: { some: rel } }] },
    orderBy: { inUniverseDate: "desc" },
    take,
    select: { id: true, title: true, slug: true, inUniverseDate: true, category: true, subtitle: true },
  });
}

/** A team's season-by-season lineup, from its published race entries. */
export async function teamLineups(u: Universe, teamId: string) {
  const entries = await db.raceEntry.findMany({
    where: { teamId, race: { resultsState: "PUBLISHED", date: { lte: u.currentDate }, season: visible.season(u) } },
    select: {
      carNumber: true,
      finishPosition: true,
      startPosition: true,
      driverId: true,
      recordedDriverName: true,
      driver: { select: { slug: true, firstName: true, lastName: true, suffix: true, isPublic: true } },
      manufacturer: { select: { name: true, slug: true } },
      race: { select: { season: { select: { year: true } } } },
    },
  });
  type Row = { year: number; drivers: Map<string, { name: string; slug: string | null; cars: Set<string>; starts: number; wins: number }>; makes: Map<string, string>; wins: number; starts: number };
  const years = new Map<number, Row>();
  for (const e of entries) {
    const y = e.race.season.year;
    const row = years.get(y) ?? { year: y, drivers: new Map(), makes: new Map(), wins: 0, starts: 0 };
    const pub = e.driver && e.driver.isPublic;
    const key = pub ? e.driverId! : (e.recordedDriverName ?? "unknown");
    const d = row.drivers.get(key) ?? { name: pub ? `${e.driver!.firstName} ${e.driver!.lastName}${e.driver!.suffix ? ` ${e.driver!.suffix}` : ""}` : (e.recordedDriverName ?? "Unknown driver"), slug: pub ? e.driver!.slug : null, cars: new Set<string>(), starts: 0, wins: 0 };
    if (e.carNumber) d.cars.add(e.carNumber);
    const started = e.startPosition !== null || e.finishPosition !== null;
    if (started) {
      d.starts++;
      row.starts++;
    }
    if (e.finishPosition === 1) {
      d.wins++;
      row.wins++;
    }
    row.drivers.set(key, d);
    if (e.manufacturer) row.makes.set(e.manufacturer.slug, e.manufacturer.name);
    years.set(y, row);
  }
  return [...years.values()]
    .sort((a, b) => a.year - b.year)
    .map((r) => ({ year: r.year, starts: r.starts, wins: r.wins, drivers: [...r.drivers.values()].sort((a, b) => b.starts - a.starts), makes: [...r.makes.entries()].map(([slug, name]) => ({ slug, name })) }));
}

const OTHER = { isPremier: false };
/** Written about a race or season of the Grand National series, or linked to one. */
const ABOUT_GRAND_NATIONAL: Prisma.ContentDocumentWhereInput = { OR: [{ race: { season: { series: OTHER } } }, { season: { series: OTHER } }, { relations: { some: { OR: [{ race: { season: { series: OTHER } } }, { season: { series: OTHER } }] } } }] };

/** The latest headlines about a series. */
export async function articlesOfSeries(u: Universe, kind: SeriesKind, take = 10) {
  return db.contentDocument.findMany({
    where: { AND: [articleWhere(u), kind === "premier" ? { NOT: ABOUT_GRAND_NATIONAL } : ABOUT_GRAND_NATIONAL] },
    orderBy: { inUniverseDate: { sort: "desc", nulls: "last" } },
    take,
    select: { id: true, title: true, slug: true, inUniverseDate: true, category: true, subtitle: true },
  });
}

/**
 * Headlines dated in a year (season pages). A Grand National season shows what
 * was written about that series; the premier series' pages show everything else.
 */
export async function articlesInYear(u: Universe, year: number, kind: SeriesKind = "premier", take = 10) {
  return db.contentDocument.findMany({
    where: { AND: [articleWhere(u), { inUniverseDate: { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31)) } }, kind === "premier" ? { NOT: ABOUT_GRAND_NATIONAL } : ABOUT_GRAND_NATIONAL] },
    orderBy: { inUniverseDate: "asc" },
    take,
    select: { id: true, title: true, slug: true, inUniverseDate: true, category: true, subtitle: true },
  });
}
