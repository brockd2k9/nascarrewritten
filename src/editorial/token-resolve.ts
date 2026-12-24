import "server-only";
import type { Db, Tx } from "@/lib/db";
import { displayName } from "@/lib/format";
import { visible } from "@/lib/queries/visibility";
import { racePath, seasonLabel, seasonPath, SEASON_REF, SERIES_REF, seriesWhere, type SeriesKind } from "@/lib/series";
import type { Universe } from "@/lib/universe";
import { lineKey, storedKey } from "@/stats/lines";
import { formatValue, parseTokens, tokenShape, type ResolvedToken, type Token, type TokenShape } from "./tokens";
import { mediaUrl, photoCredit } from "./media-format";

type Client = Db | Tx;
const n = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? null : Number(v.toString()));
const fail = (error: string): ResolvedToken => ({ ok: false, text: "", value: null, error, deps: [] });

/**
 * Resolve every token in the given texts against the database. Values come
 * only from the statistics engine's tables (StatLine, RaceStat,
 * StandingsRow, EventAggregate) and entity records; nothing is computed here.
 */
export async function resolveTokens(client: Client, u: Universe, texts: string[]): Promise<Map<string, ResolvedToken>> {
  const tokens = new Map<string, Token>();
  for (const t of texts.flatMap((x) => parseTokens(x))) tokens.set(t.raw, t);
  const out = new Map<string, ResolvedToken>();
  if (!tokens.size) return out;

  const shapes = new Map<string, TokenShape>();
  for (const [raw, t] of tokens) {
    const s = tokenShape(t);
    if ("error" in s) out.set(raw, fail(s.error));
    else shapes.set(raw, s);
  }
  // Each series' tokens are answered from that series' record book alone.
  for (const kind of ["premier", "grand-national"] as const) {
    const own = new Map([...shapes].filter(([, s]) => s.series === kind));
    if (own.size) await resolveSeries(client, u, kind, tokens, own, out);
  }
  return out;
}

async function resolveSeries(client: Client, u: Universe, kind: SeriesKind, tokens: Map<string, Token>, shapes: Map<string, TokenShape>, out: Map<string, ResolvedToken>) {
  const want = (k: string) => [...new Set([...shapes.values()].flatMap((s) => [s.subject === k ? s.ref : null, k === "track" ? s.track : null, k === "season" && s.season ? String(s.season) : null]).filter((x): x is string => !!x))];

  const series = await client.series.findFirst({ where: seriesWhere(kind), select: { id: true } });
  const stored = (key: string, scope: string) => storedKey(key, scope, { id: series?.id ?? "-", premier: kind === "premier" });
  const [people, teams, makes, tracks, seasons, media] = [
    await client.person.findMany({ where: { slug: { in: want("driver") } }, select: { id: true, slug: true, firstName: true, lastName: true, suffix: true, isPublic: true, birthDate: true } }),
    await client.team.findMany({ where: { slug: { in: want("team") } }, select: { id: true, slug: true, name: true } }),
    await client.manufacturer.findMany({ where: { slug: { in: want("manufacturer") } }, select: { id: true, slug: true, name: true } }),
    await client.track.findMany({ where: { slug: { in: want("track") } }, select: { id: true, slug: true, name: true } }),
    await client.season.findMany({
      where: { year: { in: [...want("season"), ...want("race").map((r) => r.split("/")[0]!)].map(Number) }, seriesId: series?.id ?? "-" },
      select: { id: true, year: true, status: true, series: SERIES_REF },
    }),
    await client.mediaAsset.findMany({ where: { slug: { in: want("media") } } }),
  ];
  const raceRefs = want("race").map((r) => ({ year: Number(r.split("/")[0]), slug: r.split("/")[1]! }));
  const seasonByYear = new Map(seasons.map((s) => [s.year, s]));
  const races = raceRefs.length
    ? await client.race.findMany({
        where: { OR: raceRefs.map((r) => ({ slug: r.slug, seasonId: seasonByYear.get(r.year)?.id ?? "-" })) },
        select: { id: true, slug: true, name: true, actualLaps: true, resultsState: true, date: true, seasonId: true, season: SEASON_REF },
      })
    : [];
  const visiblePeople = new Set(
    (await client.person.findMany({ where: { id: { in: people.map((p) => p.id) }, ...visible.person(u) }, select: { id: true } })).map((p) => p.id),
  );

  const bySlug = {
    driver: new Map(people.map((p) => [p.slug, { id: p.id, name: displayName(p), href: visiblePeople.has(p.id) ? `/drivers/${p.slug}` : null }])),
    team: new Map(teams.map((t) => [t.slug, { id: t.id, name: t.name, href: `/teams/${t.slug}` }])),
    manufacturer: new Map(makes.map((m) => [m.slug, { id: m.id, name: m.name, href: `/manufacturers/${m.slug}` }])),
    track: new Map(tracks.map((t) => [t.slug, { id: t.id, name: t.name, href: `/tracks/${t.slug}` }])),
  };
  const raceByRef = new Map(races.map((r) => [`${r.season.year}/${r.slug}`, r]));
  const mediaBySlug = new Map(media.map((m) => [m.slug, m]));
  const link = (name: string, href: string | null) => (href ? `[${name}](${href})` : name);
  const subjectType = { driver: "DRIVER", team: "TEAM", manufacturer: "MANUFACTURER" } as const;

  // Batch the statistic lines.
  const lineKeys = new Map<string, string>();
  for (const [raw, s] of shapes) {
    if (!s.def.column || !(s.subject in subjectType)) continue;
    const subj = bySlug[s.subject as "driver" | "team" | "manufacturer"].get(s.ref);
    const season = s.season !== null ? seasonByYear.get(s.season) : null;
    const track = s.track ? bySlug.track.get(s.track) : null;
    if (!subj || (s.season !== null && !season) || (s.track && !track)) continue;
    const scope = season ? "SEASON" : track ? "TRACK" : "CAREER";
    lineKeys.set(raw, stored(lineKey(scope, subjectType[s.subject as "driver"], subj.id, season?.id ?? null, track?.id ?? null), scope));
  }
  const lines = new Map(
    (await client.statLine.findMany({ where: { key: { in: [...new Set(lineKeys.values())] } } })).map((l) => [l.key, l as unknown as Record<string, unknown>]),
  );
  const raceStats = new Map((await client.raceStat.findMany({ where: { raceId: { in: races.map((r) => r.id) } } })).map((r) => [r.raceId, r]));
  const keyEntryIds = [...raceStats.values()].flatMap((r) => [r.winnerEntryId, r.poleEntryId]).filter((x): x is string => !!x);
  const keyEntries = new Map(
    (
      await client.raceEntry.findMany({
        where: { id: { in: keyEntryIds } },
        select: { id: true, recordedDriverName: true, driver: { select: { id: true, slug: true, firstName: true, lastName: true, suffix: true } } },
      })
    ).map((e) => [e.id, e]),
  );
  const finals = await client.standingsRow.findMany({
    where: { seasonId: { in: seasons.map((s) => s.id) }, isFinal: true, position: { in: [1, 2] } },
    select: { seasonId: true, championship: true, position: true, driverId: true, teamId: true, carNumber: true },
  });
  const finalPeople = new Map(
    (
      await client.person.findMany({
        where: { id: { in: finals.map((f) => f.driverId).filter((x): x is string => !!x) } },
        select: { id: true, slug: true, firstName: true, lastName: true, suffix: true },
      })
    ).map((p) => [p.id, p]),
  );
  const finalTeams = new Map((await client.team.findMany({ where: { id: { in: finals.map((f) => f.teamId).filter((x): x is string => !!x) } }, select: { id: true, slug: true, name: true } })).map((t) => [t.id, t]));
  const visibleFinal = new Set((await client.person.findMany({ where: { id: { in: [...finalPeople.keys()] }, ...visible.person(u) }, select: { id: true } })).map((p) => p.id));
  const aggregates = new Map(
    (
      await client.eventAggregate.findMany({
        where: { key: { in: [...seasons.map((s) => `SEASON|${s.id}`), ...tracks.map((t) => stored(`TRACK|${t.id}`, "TRACK"))] } },
        select: { key: true, races: true },
      })
    ).map((a) => [a.key, a.races]),
  );

  const personLink = async (id: string | null | undefined, fallback: string | null) => {
    if (!id) return fallback;
    const p = finalPeople.get(id) ?? (await client.person.findUnique({ where: { id }, select: { id: true, slug: true, firstName: true, lastName: true, suffix: true } }));
    if (!p) return fallback;
    const pub = visibleFinal.has(id) || (await client.person.count({ where: { id, ...visible.person(u) } })) > 0;
    return link(displayName(p), pub ? `/drivers/${p.slug}` : null);
  };

  for (const [raw, s] of shapes) {
    const def = s.def;
    const deps: string[] = [];
    // ── photos ──
    if (s.subject === "media") {
      const m = mediaBySlug.get(s.ref);
      if (!m) {
        out.set(raw, fail(`No image with slug "${s.ref}" in the media library.`));
        continue;
      }
      if (!m.isPublic) {
        out.set(raw, fail(`The image "${m.title}" is not public.`));
        continue;
      }
      const caption = tokens.get(raw)!.args.caption ?? m.caption ?? null;
      const credit = photoCredit(m);
      const url = mediaUrl(m);
      out.set(raw, {
        ok: true,
        text: `![${(caption ?? m.title).replace(/[[\]]/g, "")}](${url}${credit ? ` "${credit.replace(/"/g, "'")}"` : ""})`,
        value: m.id,
        photo: { id: m.id, url, title: m.title, caption, credit, width: m.width, height: m.height },
        deps: [`media:${m.id}`],
      });
      continue;
    }
    // ── seasons ──
    const seasonYear = s.subject === "season" ? Number(s.ref) : s.season;
    if (seasonYear !== null && seasonYear > u.currentYear) {
      out.set(raw, fail(`${seasonYear} is after the archive's present (${u.currentYear}).`));
      continue;
    }
    if (s.subject === "season") {
      const season = seasonByYear.get(Number(s.ref));
      if (!season) {
        out.set(raw, fail(`There is no ${s.ref} season in the archive.`));
        continue;
      }
      deps.push(`season:${season.id}`);
      if (def.name === "name") {
        out.set(raw, { ok: true, text: link(seasonLabel(season), seasonPath(season)), value: season.year, deps });
      } else if (def.name === "races") {
        const v = aggregates.get(`SEASON|${season.id}`) ?? null;
        out.set(raw, { ok: true, text: formatValue(v, "int") ?? "—", value: v, unknown: v === null, deps });
      } else {
        const pos = def.name === "champion" ? 1 : 2;
        if (season.status !== "COMPLETE") {
          out.set(raw, fail(`The ${season.year} season is not complete, so it has no ${def.name === "champion" ? "champion" : "runner-up"}.`));
          continue;
        }
        const row = finals.find((f) => f.seasonId === season.id && f.championship === s.championship && f.position === pos);
        if (!row) {
          out.set(raw, { ok: true, text: "—", value: null, unknown: true, deps });
          continue;
        }
        let text: string;
        if (row.driverId) text = (await personLink(row.driverId, "—"))!;
        else {
          const t = row.teamId ? finalTeams.get(row.teamId) : null;
          text = t ? link(`${t.name}${row.carNumber ? ` #${row.carNumber}` : ""}`, `/teams/${t.slug}`) : "—";
        }
        out.set(raw, { ok: true, text, value: row.driverId ?? `${row.teamId}#${row.carNumber}`, deps });
      }
      continue;
    }
    // ── races ──
    if (s.subject === "race") {
      const race = raceByRef.get(s.ref);
      if (!race) {
        out.set(raw, fail(`No race "${s.ref}" (year/slug) in the archive.`));
        continue;
      }
      deps.push(`race:${race.id}`, `season:${race.seasonId}`);
      if (def.name === "name") {
        out.set(raw, { ok: true, text: link(`${race.season.year} ${race.name}`, racePath(race)), value: race.id, deps });
        continue;
      }
      if (race.resultsState !== "PUBLISHED" || (race.date && race.date > u.currentDate)) {
        out.set(raw, fail(`The results of ${race.season.year} ${race.name} are not published.`));
        continue;
      }
      const rs = raceStats.get(race.id);
      if (def.name === "winner" || def.name === "pole") {
        const e = rs ? keyEntries.get((def.name === "winner" ? rs.winnerEntryId : rs.poleEntryId) ?? "") : undefined;
        if (!e) {
          out.set(raw, { ok: true, text: "—", value: null, unknown: true, deps });
          continue;
        }
        if (e.driver) deps.push(`person:${e.driver.id}`);
        out.set(raw, { ok: true, text: (await personLink(e.driver?.id, e.recordedDriverName ?? "—"))!, value: e.driver?.id ?? e.recordedDriverName, deps });
        continue;
      }
      const v =
        def.name === "laps"
          ? race.actualLaps
          : rs
            ? ({ cautions: rs.cautions, cautionlaps: rs.cautionLaps, leadchanges: rs.leadChanges, leaders: rs.leaders, starters: rs.starters } as Record<string, number | null>)[def.name] ?? null
            : null;
      out.set(raw, { ok: true, text: formatValue(v, def.format) ?? "—", value: v, unknown: v === null, deps });
      continue;
    }
    // ── tracks (name, races) ──
    if (s.subject === "track") {
      const t = bySlug.track.get(s.ref);
      if (!t) {
        out.set(raw, fail(`No track with slug "${s.ref}".`));
        continue;
      }
      deps.push(`track:${t.id}`);
      if (def.name === "name") out.set(raw, { ok: true, text: link(t.name, t.href), value: t.id, deps });
      else {
        const v = aggregates.get(stored(`TRACK|${t.id}`, "TRACK")) ?? null;
        out.set(raw, { ok: true, text: formatValue(v, "int") ?? "—", value: v, unknown: v === null, deps });
      }
      continue;
    }
    // ── drivers, teams, manufacturers ──
    const subj = bySlug[s.subject as "driver" | "team" | "manufacturer"].get(s.ref);
    if (!subj) {
      out.set(raw, fail(`No ${s.subject} with slug "${s.ref}".`));
      continue;
    }
    deps.push(`${s.subject === "driver" ? "person" : s.subject}:${subj.id}`);
    if (def.name === "name") {
      out.set(raw, { ok: true, text: link(subj.name, subj.href), value: subj.id, deps });
      continue;
    }
    if (s.season !== null) {
      const season = seasonByYear.get(s.season);
      if (!season) {
        out.set(raw, fail(`There is no ${s.season} season in the archive.`));
        continue;
      }
      deps.push(`season:${season.id}`);
    }
    if (s.track) {
      const t = bySlug.track.get(s.track);
      if (!t) {
        out.set(raw, fail(`No track with slug "${s.track}".`));
        continue;
      }
      deps.push(`track:${t.id}`);
    }
    if ((def.name === "position" || def.name === "points") && s.season === null) {
      out.set(raw, fail(`{{${def.name}}} needs season:YYYY.`));
      continue;
    }
    const line = lines.get(lineKeys.get(raw) ?? "");
    const v = line ? n(line[def.column!] as never) : null;
    out.set(raw, { ok: true, text: formatValue(v, def.format) ?? "—", value: v, unknown: v === null, deps });
  }
}
