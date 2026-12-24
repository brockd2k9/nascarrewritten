import "server-only";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { displayName } from "@/lib/format";
import { visible } from "@/lib/queries/visibility";
import { kindOf, racePath, SEASON_REF, seasonPath, SERIES_REF, seriesTag, type SeriesKind } from "@/lib/series";
import type { Universe } from "@/lib/universe";

/**
 * The history of the universe, presented as fact. Curated TimelineEvents
 * (some written from the divergence ledger — the ledger itself never leaves
 * the admin) are merged with events derived from the record: championships,
 * debuts, first victories, team formations, track openings and
 * reconfigurations, points-system changes, and drivers' public timelines.
 */

export interface TimelineItem {
  key: string;
  year: number;
  /** ISO date when known to the day. */
  date: string | null;
  when: string;
  category: string;
  title: string;
  description: string | null;
  href: string | null;
  importance: number;
  personIds: string[];
  teamId: string | null;
  trackId: string | null;
  manufacturerId: string | null;
  /** Where the event comes from (for the admin): curated, record, driver. */
  source: "curated" | "record" | "driver";
}

export interface TimelineFilter {
  yearFrom?: number | null;
  yearTo?: number | null;
  personId?: string | null;
  teamId?: string | null;
  trackId?: string | null;
  manufacturerId?: string | null;
  category?: string | null;
  /** 1 = landmarks only, 2 = notable (default), 3 = everything. */
  detail?: number;
  /** Include every race winner (season timelines). */
  races?: boolean;
  /**
   * One series' championships, wins and debuts only (season pages). Without
   * it the timeline tells both: the premier series, and the landmarks of the
   * Grand National series, named as such.
   */
  series?: SeriesKind;
}

type Row = { personId: string; raceId: string; year: number; date: Date | null; datePrecision: string; name: string; slug: string; teamId: string | null; manufacturerId: string | null; trackId: string };

export async function loadTimeline(u: Universe, f: TimelineFilter = {}): Promise<TimelineItem[]> {
  const yearFrom = f.yearFrom ?? 1900;
  const yearTo = Math.min(f.yearTo ?? u.currentYear, u.currentYear);
  const detail = f.detail ?? 2;
  const items: TimelineItem[] = [];
  const inRange = (y: number) => y >= yearFrom && y <= yearTo;
  const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  const when = (d: Date | null, p: string, y: number) => formatPartialDate(d, p as never) ?? String(y);
  const isPast = (d: Date | null) => !d || d <= u.currentDate;

  const allSeries = await db.series.findMany({ where: { OR: [{ isPremier: true }, { slug: "grand-national" }] }, orderBy: { isPremier: "desc" }, select: { id: true, ...SERIES_REF.select } });
  const series = allSeries.find((s) => s.isPremier);
  const premier = f.series !== "grand-national";
  const seasons = await db.season.findMany({
    where: { seriesId: series?.id ?? "-", year: { gte: yearFrom, lte: yearTo } },
    orderBy: { year: "asc" },
    select: { id: true, year: true, status: true, driverPointsSystemId: true, driverPointsSystem: { select: { name: true } } },
  });
  const publicPeople = new Map(
    (await db.person.findMany({ where: visible.person(u), select: { id: true, slug: true, firstName: true, lastName: true, suffix: true } })).map((p) => [p.id, p]),
  );
  const pname = (id: string | null | undefined) => (id && publicPeople.get(id) ? displayName(publicPeople.get(id)!) : null);
  const phref = (id: string | null | undefined) => (id && publicPeople.get(id) ? `/drivers/${publicPeople.get(id)!.slug}` : null);

  // ── curated events ──
  const curated = await db.timelineEvent.findMany({
    where: {
      isPublic: true,
      year: { gte: yearFrom, lte: yearTo },
      OR: [{ date: null }, { date: { lte: u.currentDate } }],
      ...(f.personId ? { OR: [{ personId: f.personId }, { person2Id: f.personId }] } : {}),
      ...(f.teamId ? { teamId: f.teamId } : {}),
      ...(f.trackId ? { trackId: f.trackId } : {}),
      ...(f.manufacturerId ? { manufacturerId: f.manufacturerId } : {}),
      importance: { lte: Math.max(detail, f.personId || f.teamId || f.trackId || f.manufacturerId ? 3 : detail) },
    },
    include: {
      race: { select: { slug: true, season: SEASON_REF } },
      season: SEASON_REF,
      document: { select: { slug: true, kind: true, publishedRevisionId: true, inUniverseDate: true } },
    },
  });
  for (const e of curated) {
    const about = e.race?.season ?? e.season;
    if (f.series && (about ? kindOf(about.series) !== f.series : f.series !== "premier")) continue;
    const docHref = e.document?.kind === "ARTICLE" && e.document.slug && e.document.publishedRevisionId && isPast(e.document.inUniverseDate) ? `/news/${e.document.slug}` : null;
    items.push({
      key: `te:${e.id}`,
      year: e.year,
      date: iso(e.date),
      when: when(e.date, e.datePrecision, e.year),
      category: e.category,
      title: e.title,
      description: e.description,
      href: docHref ?? (e.race ? racePath(e.race) : null),
      importance: e.importance,
      personIds: [e.personId, e.person2Id].filter((x): x is string => !!x),
      teamId: e.teamId,
      trackId: e.trackId,
      manufacturerId: e.manufacturerId,
      source: "curated",
    });
  }

  // ── what each series' record says ──
  const teamNames = new Map((await db.team.findMany({ where: visible.team(u), select: { id: true, name: true, slug: true, foundedYear: true, closedYear: true } })).map((t) => [t.id, t]));
  const makes = new Map((await db.manufacturer.findMany({ select: { id: true, name: true, slug: true } })).map((m) => [m.id, m]));
  for (const sr of allSeries) {
    if (f.series && kindOf(sr) !== f.series) continue;
    const tag = seriesTag(sr) ? `${seriesTag(sr)} ` : "";
    const k = tag ? "gn-" : "";
    const raceHref = (r: Row) => racePath({ slug: r.slug, season: { year: r.year, series: sr } });
    const ofSeries = sr === series ? seasons : await db.season.findMany({ where: { seriesId: sr.id, year: { gte: yearFrom, lte: yearTo } }, orderBy: { year: "asc" }, select: { id: true, year: true, status: true } });
    const seasonYear = new Map(ofSeries.map((s) => [s.id, s.year]));
    // ── championships ──
    const complete = ofSeries.filter((s) => s.status === "COMPLETE");
    const finals = await db.standingsRow.findMany({ where: { seasonId: { in: complete.map((s) => s.id) }, isFinal: true, position: 1, championship: "DRIVER" }, select: { seasonId: true, driverId: true, raceId: true } });
    const finalRaces = new Map((await db.race.findMany({ where: { id: { in: finals.map((x) => x.raceId) } }, select: { id: true, date: true, datePrecision: true } })).map((r) => [r.id, r]));
    for (const c of finals) {
      const y = seasonYear.get(c.seasonId)!;
      const name = pname(c.driverId);
      if (!name) continue;
      const r = finalRaces.get(c.raceId);
      items.push({ key: `${k}champ:${y}`, year: y, date: iso(r?.date ?? null), when: when(r?.date ?? null, r?.datePrecision ?? "YEAR", y), category: "CHAMPIONSHIP", title: `${name} wins the ${y} ${tag}championship`, description: null, href: `${seasonPath({ year: y, series: sr })}/standings`, importance: tag ? 2 : 1, personIds: [c.driverId!], teamId: null, trackId: null, manufacturerId: null, source: "record" });
    }

    // ── wins and debuts from the record ──
    const wins = await db.$queryRaw<Row[]>`
      SELECT es."driverId" AS "personId", es."raceId", s.year, r.date, r."datePrecision"::text AS "datePrecision", r.name, r.slug, es."teamId", es."manufacturerId", r."trackId"
      FROM "EntryStat" es JOIN "Race" r ON r.id = es."raceId" JOIN "Season" s ON s.id = es."seasonId"
      WHERE es."isWin" AND es."driverId" IS NOT NULL AND s."seriesId" = ${sr.id} AND s.year <= ${yearTo}
      ORDER BY s.year, r.sequence`;
    const winsPast = wins.filter((w) => isPast(w.date));
    const firstWin = new Map<string, Row>();
    for (const w of winsPast) if (!firstWin.has(w.personId)) firstWin.set(w.personId, w);
    for (const w of firstWin.values()) {
      if (!inRange(w.year) || !pname(w.personId)) continue;
      items.push({ key: `${k}fw:${w.personId}`, year: w.year, date: iso(w.date), when: when(w.date, w.datePrecision, w.year), category: "MAJOR_VICTORY", title: `${pname(w.personId)} scores a first ${tag || "career "}victory`, description: `${w.year} ${w.name}`, href: raceHref(w), importance: tag && f.personId !== w.personId ? 3 : 2, personIds: [w.personId], teamId: w.teamId, trackId: w.trackId, manufacturerId: w.manufacturerId, source: "record" });
    }
    if (f.races || f.personId || f.teamId || f.trackId || f.manufacturerId) {
      for (const w of winsPast) {
        if (!inRange(w.year) || firstWin.get(w.personId) === w || !pname(w.personId)) continue;
        if (!f.races && !((f.personId && w.personId === f.personId) || (f.teamId && w.teamId === f.teamId) || (f.trackId && w.trackId === f.trackId) || (f.manufacturerId && w.manufacturerId === f.manufacturerId))) continue;
        items.push({ key: `win:${w.raceId}`, year: w.year, date: iso(w.date), when: when(w.date, w.datePrecision, w.year), category: "MAJOR_VICTORY", title: `${pname(w.personId)} wins the ${w.name}${tag ? ` (${tag.trim()})` : ""}`, description: null, href: raceHref(w), importance: 3, personIds: [w.personId], teamId: w.teamId, trackId: w.trackId, manufacturerId: w.manufacturerId, source: "record" });
      }
    }
    // First victory for a team and a manufacturer.
    const firstTeam = new Map<string, Row>();
    const firstMake = new Map<string, Row>();
    for (const w of winsPast) {
      if (w.teamId && !firstTeam.has(w.teamId)) firstTeam.set(w.teamId, w);
      if (w.manufacturerId && !firstMake.has(w.manufacturerId)) firstMake.set(w.manufacturerId, w);
    }
    if (!tag && (f.teamId || detail >= 2))
      for (const [teamId, w] of firstTeam) {
        const t = teamNames.get(teamId);
        if (!t || !inRange(w.year) || (f.teamId && f.teamId !== teamId)) continue;
        items.push({ key: `tw:${teamId}`, year: w.year, date: iso(w.date), when: when(w.date, w.datePrecision, w.year), category: "TEAM_DEVELOPMENT", title: `${t.name} wins for the first time`, description: `${w.year} ${w.name}${pname(w.personId) ? `, with ${pname(w.personId)}` : ""}`, href: raceHref(w), importance: f.teamId ? 2 : 3, personIds: [w.personId], teamId, trackId: w.trackId, manufacturerId: w.manufacturerId, source: "record" });
      }
    for (const [mid, w] of tag ? [] : firstMake) {
      const m = makes.get(mid);
      if (!m || !inRange(w.year)) continue;
      items.push({ key: `mw:${mid}`, year: w.year, date: iso(w.date), when: when(w.date, w.datePrecision, w.year), category: "MANUFACTURER", title: `First victory for ${m.name}`, description: `${w.year} ${w.name}${pname(w.personId) ? `, driven by ${pname(w.personId)}` : ""}`, href: raceHref(w), importance: 2, personIds: [w.personId], teamId: w.teamId, trackId: w.trackId, manufacturerId: mid, source: "record" });
    }
    // Debuts: shown for drivers who went on to win, or when following one driver.
    if (detail >= 2 || f.personId) {
      const debuts = await db.$queryRaw<Row[]>`
        SELECT DISTINCT ON (es."driverId") es."driverId" AS "personId", es."raceId", s.year, r.date, r."datePrecision"::text AS "datePrecision", r.name, r.slug, es."teamId", es."manufacturerId", r."trackId"
        FROM "EntryStat" es JOIN "Race" r ON r.id = es."raceId" JOIN "Season" s ON s.id = es."seasonId"
        WHERE es."isStart" AND es."driverId" IS NOT NULL AND s."seriesId" = ${sr.id} AND s.year <= ${yearTo}
        ORDER BY es."driverId", s.year, r.sequence`;
      for (const d of debuts) {
        if (!inRange(d.year) || !isPast(d.date) || !pname(d.personId)) continue;
        if (!firstWin.has(d.personId) && f.personId !== d.personId && detail < 3) continue;
        items.push({ key: `${k}debut:${d.personId}`, year: d.year, date: iso(d.date), when: when(d.date, d.datePrecision, d.year), category: "DRIVER_DEBUT", title: `${pname(d.personId)} makes a first ${tag}start`, description: `${d.year} ${d.name}`, href: raceHref(d), importance: firstWin.has(d.personId) && !tag ? 2 : 3, personIds: [d.personId], teamId: d.teamId, trackId: d.trackId, manufacturerId: d.manufacturerId, source: "record" });
      }
    }
  }

  // ── teams founded / closed ──
  for (const t of premier ? teamNames.values() : []) {
    if (t.foundedYear && inRange(t.foundedYear)) items.push({ key: `tf:${t.id}`, year: t.foundedYear, date: null, when: String(t.foundedYear), category: "TEAM_FORMATION", title: `${t.name} is founded`, description: null, href: `/teams/${t.slug}`, importance: 2, personIds: [], teamId: t.id, trackId: null, manufacturerId: null, source: "record" });
    if (t.closedYear && inRange(t.closedYear)) items.push({ key: `tc:${t.id}`, year: t.closedYear, date: null, when: String(t.closedYear), category: "TEAM_DEVELOPMENT", title: `${t.name} closes its doors`, description: null, href: `/teams/${t.slug}`, importance: 2, personIds: [], teamId: t.id, trackId: null, manufacturerId: null, source: "record" });
  }

  // ── tracks opened, reconfigured, closed ──
  const tracks = !premier ? [] : await db.track.findMany({ where: visible.track(u), select: { id: true, name: true, slug: true, openedYear: true, closedYear: true, layouts: { orderBy: { validFrom: "asc" }, select: { name: true, validFrom: true, lengthMiles: true, surface: true, banking: true } } } });
  for (const t of tracks) {
    if (t.openedYear && inRange(t.openedYear)) items.push({ key: `to:${t.id}`, year: t.openedYear, date: null, when: String(t.openedYear), category: "TRACK_DEVELOPMENT", title: `${t.name} opens`, description: null, href: `/tracks/${t.slug}`, importance: 2, personIds: [], teamId: null, trackId: t.id, manufacturerId: null, source: "record" });
    for (const [i, l] of t.layouts.entries()) {
      if (i === 0 || !l.validFrom || !inRange(l.validFrom)) continue;
      const bits = [l.lengthMiles ? `${Number(l.lengthMiles)} miles` : null, l.surface !== "UNKNOWN" ? l.surface.toLowerCase() : null, l.banking ? `banking ${l.banking}` : null].filter(Boolean).join(", ");
      items.push({ key: `tl:${t.id}:${i}`, year: l.validFrom, date: null, when: String(l.validFrom), category: "TRACK_DEVELOPMENT", title: `${t.name} reconfigured: ${l.name}`, description: bits || null, href: `/tracks/${t.slug}`, importance: 2, personIds: [], teamId: null, trackId: t.id, manufacturerId: null, source: "record" });
    }
    if (t.closedYear && inRange(t.closedYear)) items.push({ key: `tx:${t.id}`, year: t.closedYear, date: null, when: String(t.closedYear), category: "TRACK_DEVELOPMENT", title: `${t.name} closes`, description: null, href: `/tracks/${t.slug}`, importance: 2, personIds: [], teamId: null, trackId: t.id, manufacturerId: null, source: "record" });
  }

  // ── points-system changes ──
  for (const [i, s] of premier ? seasons.entries() : []) {
    const prev = seasons[i - 1];
    if (!prev || !s.driverPointsSystemId || prev.year !== s.year - 1 || prev.driverPointsSystemId === s.driverPointsSystemId) continue;
    items.push({ key: `pts:${s.year}`, year: s.year, date: null, when: String(s.year), category: "RULE_CHANGE", title: `A new points system takes effect`, description: s.driverPointsSystem?.name ?? null, href: `/seasons/${s.year}`, importance: 2, personIds: [], teamId: null, trackId: null, manufacturerId: null, source: "record" });
  }

  // ── drivers' public timelines ──
  const personEvents = !premier ? [] : await db.personTimelineEvent.findMany({ where: { ...visible.timeline(u), ...(f.personId ? { personId: f.personId } : {}) }, select: { id: true, personId: true, date: true, datePrecision: true, type: true, title: true, description: true } });
  const typeCat: Record<string, string> = { RETIREMENT: "RETIREMENT", TEAM_CHANGE: "TEAM_DEVELOPMENT", COMEBACK: "HISTORICAL_DEVELOPMENT", HALL_OF_FAME: "HISTORICAL_DEVELOPMENT", AWARD: "HISTORICAL_DEVELOPMENT", MILESTONE: "MAJOR_VICTORY" };
  for (const e of personEvents) {
    if (!e.date || !pname(e.personId)) continue;
    const y = e.date.getUTCFullYear();
    if (!inRange(y)) continue;
    const cat = typeCat[e.type] ?? "OTHER";
    items.push({ key: `pe:${e.id}`, year: y, date: e.datePrecision === "DAY" ? iso(e.date) : null, when: when(e.date, e.datePrecision, y), category: cat, title: `${pname(e.personId)}: ${e.title}`, description: e.description, href: phref(e.personId), importance: e.type === "RETIREMENT" ? 2 : 3, personIds: [e.personId], teamId: null, trackId: null, manufacturerId: null, source: "driver" });
  }

  // ── filter and order ──
  const followOne = !!(f.personId || f.teamId || f.trackId || f.manufacturerId);
  return items
    .filter((i) => inRange(i.year))
    .filter((i) => i.importance <= (followOne || f.races ? 3 : detail))
    .filter((i) => !f.category || i.category === f.category)
    .filter((i) => !f.personId || i.personIds.includes(f.personId))
    .filter((i) => !f.teamId || i.teamId === f.teamId)
    .filter((i) => !f.trackId || i.trackId === f.trackId)
    .filter((i) => !f.manufacturerId || i.manufacturerId === f.manufacturerId)
    .sort((a, b) => a.year - b.year || (a.date ?? `${a.year}-12-31`).localeCompare(b.date ?? `${b.year}-12-31`) || a.importance - b.importance || a.title.localeCompare(b.title));
}

export const CATEGORY_LABEL: Record<string, string> = {
  CHAMPIONSHIP: "Championship",
  MAJOR_VICTORY: "Victory",
  DRIVER_DEBUT: "Debut",
  RETIREMENT: "Retirement",
  TEAM_FORMATION: "Team formed",
  TEAM_DEVELOPMENT: "Teams",
  TRACK_DEVELOPMENT: "Tracks",
  MANUFACTURER: "Manufacturers",
  RULE_CHANGE: "Rules",
  RIVALRY: "Rivalry",
  HISTORICAL_DEVELOPMENT: "History",
  OTHER: "Other",
};
