import "server-only";
import type { Db, Tx } from "@/lib/db";
import { displayName } from "@/lib/format";
import { GRAND_NATIONAL_SLUG, kindOf, seriesWhere, type SeriesKind } from "@/lib/series";
import type { Universe } from "@/lib/universe";
import type { FactContext, FLine, FPerson } from "./factcheck";

type Client = Db | Tx;
const n = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? null : Number(v.toString()));
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export interface DocInput {
  id?: string;
  kind: string;
  title: string;
  subtitle: string | null;
  sections: Record<string, string>;
  date: Date | null;
  raceId: string | null;
  seasonId: string | null;
  personId: string | null;
  teamId: string | null;
  trackId: string | null;
  manufacturerId: string | null;
  relations: { personId?: string | null; teamId?: string | null; trackId?: string | null; manufacturerId?: string | null; raceId?: string | null; seasonId?: string | null }[];
}

/** What every document's check of one series reads the same: its seasons and champions, and the teams. */
export interface SeriesFacts {
  seasons: { id: string; year: number; status: string }[];
  teams: FactContext["teams"];
  champions: FactContext["champions"];
}
export type SharedFacts = Record<SeriesKind, SeriesFacts>;

/**
 * Load them once for a batch of documents checked against the same archive
 * (the staleness check reads hundreds); a single check loads its own.
 */
export async function loadSharedFacts(client: Client): Promise<SharedFacts> {
  return { premier: await loadSeriesFacts(client, "premier"), "grand-national": await loadSeriesFacts(client, "grand-national") };
}

async function loadSeriesFacts(client: Client, kind: SeriesKind): Promise<SeriesFacts> {
  const series = await client.series.findFirst({ where: seriesWhere(kind), select: { id: true } });
  const seasons = await client.season.findMany({ where: { seriesId: series?.id ?? "-" }, select: { id: true, year: true, status: true } });
  const yearOf = new Map(seasons.map((s) => [s.id, s.year]));
  const teamsRows = await client.team.findMany({ select: { id: true, name: true, names: { select: { name: true } } } });
  const teams = teamsRows.map((t) => ({ id: t.id, names: [...new Set([t.name, ...t.names.map((x) => x.name)])] }));
  const champRows = await client.standingsRow.findMany({
    where: { isFinal: true, position: 1, championship: "DRIVER", seasonId: { in: seasons.filter((s) => s.status === "COMPLETE").map((s) => s.id) } },
    select: { seasonId: true, driverId: true, subjectKey: true },
  });
  const champPeople = new Map(
    (await client.person.findMany({ where: { id: { in: champRows.map((c) => c.driverId).filter((x): x is string => !!x) } }, select: { id: true, firstName: true, lastName: true, suffix: true } })).map((p) => [p.id, p]),
  );
  const champions: FactContext["champions"] = {};
  for (const c of champRows) {
    const y = yearOf.get(c.seasonId)!;
    const p = c.driverId ? champPeople.get(c.driverId) : null;
    champions[y] = { driverId: c.driverId, name: p ? displayName(p) : null };
  }
  return { seasons, teams, champions };
}

/**
 * The series a document writes about: that of its race or season, else of the
 * races and seasons it is linked to when all are of one series, else the
 * premier series. Totals and titles in the text are checked against it.
 */
async function seriesOf(client: Client, doc: DocInput): Promise<SeriesKind> {
  const own = { raceId: doc.raceId, seasonId: doc.seasonId };
  const refs = own.raceId || own.seasonId ? [own] : doc.relations;
  const raceIds = refs.map((r) => r.raceId).filter((x): x is string => !!x);
  const seasonIds = refs.map((r) => r.seasonId).filter((x): x is string => !!x);
  if (!raceIds.length && !seasonIds.length) return "premier";
  const seasons = await client.season.findMany({ where: { OR: [{ id: { in: seasonIds } }, { races: { some: { id: { in: raceIds } } } }] }, select: { series: { select: { isPremier: true } } } });
  const kinds = new Set(seasons.map((s) => kindOf(s.series)));
  return kinds.size === 1 ? [...kinds][0]! : "premier";
}

/**
 * Everything the fact checker needs about one document, read from the
 * archive and the statistics engine's tables. People are found by the
 * capitalised words in the text (so any driver named can be checked), plus
 * the subject, related records and the race's entrants.
 */
export async function loadFactContext(client: Client, u: Universe, doc: DocInput, shared?: SharedFacts): Promise<{ ctx: FactContext; deps: Set<string> }> {
  const deps = new Set<string>();
  const text = [doc.title, doc.subtitle ?? "", ...Object.values(doc.sections)].join("\n");
  const words = [...new Set([...text.matchAll(/\b[A-Z][A-Za-z'’-]{2,}\b/g)].map((m) => m[0].replace(/['’]s$/, "")))];
  const relPeople = doc.relations.map((r) => r.personId).filter((x): x is string => !!x);
  const kind = await seriesOf(client, doc);
  const series = seriesWhere(kind);
  const { seasons, teams, champions } = shared?.[kind] ?? (await loadSeriesFacts(client, kind));
  const yearOf = new Map(seasons.map((s) => [s.id, s.year]));

  // The subject race and its entrants.
  let race: FactContext["race"] = null;
  const raceRow = doc.raceId
    ? await client.race.findUnique({
        where: { id: doc.raceId },
        include: {
          season: { select: { year: true, series: { select: { isPremier: true } } } },
          entries: { include: { driver: { select: { id: true, firstName: true, lastName: true, suffix: true } }, team: { select: { id: true, name: true } } } },
        },
      })
    : null;
  if (raceRow) {
    const rs = await client.raceStat.findUnique({ where: { raceId: raceRow.id } });
    const entryById = new Map(raceRow.entries.map((e) => [e.id, e]));
    const winner = rs?.winnerEntryId ? entryById.get(rs.winnerEntryId) : null;
    const pole = rs?.poleEntryId ? entryById.get(rs.poleEntryId) : null;
    race = {
      id: raceRow.id,
      slug: raceRow.slug,
      grandNational: !raceRow.season.series.isPremier,
      name: raceRow.name,
      year: raceRow.season.year,
      date: iso(raceRow.date),
      published: raceRow.resultsState === "PUBLISHED",
      winnerId: winner?.driverId ?? null,
      winnerName: winner ? (winner.driver ? displayName(winner.driver) : winner.recordedDriverName) : null,
      poleId: pole?.driverId ?? null,
      cautions: rs?.cautions ?? null,
      leadChanges: rs?.leadChanges ?? null,
      laps: raceRow.actualLaps,
      entries: raceRow.entries.map((e) => ({
        personId: e.driverId,
        name: e.driver ? displayName(e.driver) : (e.recordedDriverName ?? "Unknown driver"),
        finish: e.finishPosition,
        start: e.startPosition,
        lapsLed: e.lapsLed,
        teamId: e.teamId,
        teamName: e.team?.name ?? null,
        starter: e.entryOutcome !== "DID_NOT_QUALIFY" && e.entryOutcome !== "WITHDRAWN" && e.entryOutcome !== "DID_NOT_START",
      })),
    };
    deps.add(`race:${raceRow.id}`).add(`season:${raceRow.seasonId}`);
    for (const e of raceRow.entries) if (e.driverId) deps.add(`person:${e.driverId}`);
  }

  // Season summary.
  let season: FactContext["season"] = null;
  if (doc.seasonId && doc.kind === "SEASON_SUMMARY") {
    const srow = seasons.find((s) => s.id === doc.seasonId);
    if (srow) {
      deps.add(`season:${srow.id}`);
      const races = await client.race.findMany({ where: { seasonId: srow.id }, orderBy: { sequence: "asc" }, select: { id: true, name: true } });
      const stats = await client.raceStat.findMany({ where: { raceId: { in: races.map((r) => r.id) } }, select: { raceId: true, winnerEntryId: true } });
      const winners = await client.raceEntry.findMany({
        where: { id: { in: stats.map((s) => s.winnerEntryId).filter((x): x is string => !!x) } },
        select: { id: true, driverId: true, recordedDriverName: true, driver: { select: { firstName: true, lastName: true, suffix: true } } },
      });
      const wBy = new Map(winners.map((w) => [w.id, w]));
      const sBy = new Map(stats.map((s) => [s.raceId, s.winnerEntryId]));
      const final = await client.standingsRow.findMany({ where: { seasonId: srow.id, championship: "DRIVER", isFinal: true }, orderBy: { position: "asc" } });
      const fPeople = new Map(
        (await client.person.findMany({ where: { id: { in: final.map((f) => f.driverId).filter((x): x is string => !!x) } }, select: { id: true, firstName: true, lastName: true, suffix: true } })).map((p) => [p.id, p]),
      );
      season = {
        year: srow.year,
        status: srow.status,
        races: races.map((r) => {
          const w = wBy.get(sBy.get(r.id) ?? "");
          return { id: r.id, name: r.name, winnerId: w?.driverId ?? null, winnerName: w ? (w.driver ? displayName(w.driver) : w.recordedDriverName) : null };
        }),
        final: final.map((f) => ({ personId: f.driverId, name: f.driverId && fPeople.get(f.driverId) ? displayName(fPeople.get(f.driverId)!) : f.subjectKey, position: f.position, points: n(f.points) })),
      };
      for (const f of final) if (f.driverId) deps.add(`person:${f.driverId}`);
    }
  }

  // People who may be named in the text.
  const peopleRows = await client.person.findMany({
    where: {
      OR: [
        { lastName: { in: words } },
        { id: { in: [doc.personId, ...relPeople, ...(race?.entries.map((e) => e.personId) ?? [])].filter((x): x is string => !!x) } },
        { aliases: { some: { alias: { in: words } } } },
      ],
    },
    select: { id: true, slug: true, firstName: true, lastName: true, suffix: true, nickname: true, aliases: { select: { alias: true } } },
    take: 2000,
  });
  const people: FPerson[] = peopleRows.map((p) => ({
    id: p.id,
    slug: p.slug,
    name: displayName(p),
    first: p.firstName,
    last: p.lastName,
    nickname: p.nickname,
    aliases: p.aliases.map((a) => a.alias).filter((a) => a.includes(" ")),
  }));
  const ids = people.map((p) => p.id);
  if (doc.personId) deps.add(`person:${doc.personId}`);


  const lines = await client.statLine.findMany({
    where: { series, subjectType: "DRIVER", subjectId: { in: ids }, scope: { in: ["CAREER", "SEASON"] } },
    select: { scope: true, subjectId: true, seasonId: true, starts: true, wins: true, poles: true, top5: true, top10: true, championships: true, finalPosition: true, points: true },
  });
  const careers: FactContext["careers"] = {};
  const seasonLines: FactContext["seasonLines"] = {};
  for (const l of lines) {
    const line: FLine = { starts: l.starts, wins: l.wins, poles: l.poles, top5: l.top5, top10: l.top10, championships: l.championships, position: l.finalPosition, points: n(l.points) };
    if (l.scope === "CAREER") careers[l.subjectId] = line;
    else if (l.seasonId && yearOf.has(l.seasonId)) (seasonLines[l.subjectId] ??= {})[yearOf.get(l.seasonId)!] = line;
  }
  // Grouped in the database (Prisma's `distinct` reads every row and drops repeats in the app).
  const teamRows = ids.length ? await client.entryStat.groupBy({ by: ["driverId", "seasonId", "teamId"], where: { series, driverId: { in: ids } } }) : [];
  const driverTeams: FactContext["driverTeams"] = {};
  for (const r of teamRows) {
    if (!r.driverId || !r.teamId) continue;
    const y = yearOf.get(r.seasonId);
    if (y === undefined) continue;
    const byYear = (driverTeams[r.driverId] ??= {});
    (byYear[y] ??= []).push(r.teamId);
  }
  // A biography depends on every season its subject raced in (positions, titles).
  if (doc.personId && doc.kind === "BIOGRAPHY") for (const y of Object.keys(seasonLines[doc.personId] ?? {})) deps.add(`season:${seasons.find((s) => s.year === Number(y))!.id}`);
  // Championship years mentioned.
  for (const m of text.matchAll(/\b(19[4-9]\d)\b/g)) {
    const s = seasons.find((x) => x.year === Number(m[1]));
    if (s) deps.add(`season:${s.id}`);
  }

  // Team, track and manufacturer histories: their engine totals.
  const subjectTotals: FactContext["subjectTotals"] = {};
  if (doc.teamId) {
    deps.add(`team:${doc.teamId}`);
    const l = await client.statLine.findFirst({ where: { series, scope: "CAREER", subjectType: "TEAM", subjectId: doc.teamId } });
    const titles = await client.standingsRow.count({ where: { isFinal: true, position: 1, championship: "OWNER", teamId: doc.teamId, seasonId: { in: seasons.filter((s) => s.status === "COMPLETE").map((s) => s.id) } } });
    subjectTotals["Team starts"] = l?.starts ?? null;
    subjectTotals["Team wins"] = l?.wins ?? null;
    subjectTotals["Owner championships"] = titles;
  }
  if (doc.trackId) {
    deps.add(`track:${doc.trackId}`);
    const a = await client.eventAggregate.findFirst({ where: { series, scope: "TRACK", scopeId: doc.trackId } });
    subjectTotals["Races at the track"] = a?.races ?? null;
    subjectTotals["Configurations"] = await client.trackLayout.count({ where: { trackId: doc.trackId } });
  }
  if (doc.manufacturerId) {
    deps.add(`manufacturer:${doc.manufacturerId}`);
    const l = await client.statLine.findFirst({ where: { series, scope: "CAREER", subjectType: "MANUFACTURER", subjectId: doc.manufacturerId } });
    subjectTotals["Manufacturer wins"] = l?.wins ?? null;
  }
  for (const r of doc.relations) {
    if (r.raceId) deps.add(`race:${r.raceId}`);
    if (r.seasonId) deps.add(`season:${r.seasonId}`);
    if (r.personId) deps.add(`person:${r.personId}`);
    if (r.teamId) deps.add(`team:${r.teamId}`);
  }

  const brokenLinks = await findBrokenLinks(client, text);

  const ctx: FactContext = {
    currentDate: iso(u.currentDate)!,
    currentYear: u.currentYear,
    doc: {
      kind: doc.kind,
      date: iso(doc.date),
      personId: doc.personId,
      raceId: doc.raceId,
      seasonYear: doc.seasonId ? (yearOf.get(doc.seasonId) ?? null) : null,
      teamId: doc.teamId,
      trackId: doc.trackId,
      relationCount: doc.relations.length,
      relatedPersonIds: relPeople,
    },
    people,
    teams,
    champions,
    seasons: Object.fromEntries(seasons.map((s) => [s.year, s.status])),
    careers,
    seasonLines,
    driverTeams,
    race,
    season,
    subjectTotals,
    brokenLinks,
  };
  return { ctx, deps };
}

/** Internal links ("/drivers/slug", "/seasons/1975/races/slug"…) that resolve to nothing. */
export async function findBrokenLinks(client: Client, text: string): Promise<string[]> {
  const links = [...new Set([...text.matchAll(/\]\((\/[^)\s"]*)/g)].map((m) => m[1]!.replace(/[?#].*$/, "").replace(/\/$/, "")))];
  const broken: string[] = [];
  for (const l of links) {
    const all = l.split("/").filter(Boolean);
    const kind = all[0] === GRAND_NATIONAL_SLUG ? "grand-national" : "premier";
    const series = seriesWhere(kind);
    const p = kind === "premier" ? all : all.slice(1);
    let ok = true;
    if (p[0] === "drivers" && p[1]) ok = (await client.person.count({ where: { slug: p[1] } })) > 0;
    else if (p[0] === "teams" && p[1]) ok = (await client.team.count({ where: { slug: p[1] } })) > 0;
    else if (p[0] === "tracks" && p[1]) ok = (await client.track.count({ where: { slug: p[1] } })) > 0;
    else if (p[0] === "manufacturers" && p[1]) ok = (await client.manufacturer.count({ where: { slug: p[1] } })) > 0;
    else if (p[0] === "news" && p[1]) ok = (await client.contentDocument.count({ where: { slug: p[1], kind: "ARTICLE" } })) > 0;
    else if (p[0] === "seasons" && p[1]) {
      ok = /^\d{4}$/.test(p[1]) && (await client.season.count({ where: { series, year: Number(p[1]) } })) > 0;
      if (ok && p[2] === "races" && p[3]) ok = (await client.race.count({ where: { slug: p[3], season: { series, year: Number(p[1]) } } })) > 0;
    } else if (!["", "drivers", "teams", "tracks", "manufacturers", "news", "seasons", "records", "timeline", "media", "crown-jewels"].includes(p[0] ?? "")) ok = false;
    if (!ok) broken.push(l);
  }
  return broken;
}
