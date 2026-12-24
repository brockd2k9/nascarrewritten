import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { DatePrecision } from "@/generated/prisma/enums";
import { db, type Tx } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { displayName } from "@/lib/format";
import { DomainError } from "@/lib/validation/form";
import { analyzeDocument, checksJson, universeOf } from "@/editorial/analyze";
import { loadSharedFacts, type DocInput } from "@/editorial/fact-context";
import { kindOf } from "@/lib/series";
import { composeBody } from "@/editorial/sections";
import { raceDocs, RIVALRY_TYPES, seasonDocs, type GeneratedDoc, type NEvent, type NRace, type NRivalry, type NSeasonInput, type NStanding } from "@/editorial/sim-news";
import type { SimulationReport, SimulationSnapshot } from "@/simulation/run";
import { audited, type Actor, type ChangeLog } from "./audit";
import { resolveSlug } from "./crud";

/**
 * The news for an approved simulation once its results are in the archive
 * (src/editorial/sim-news.ts writes it). Every document is fact-checked
 * against the archive and published only when the check finds no
 * contradiction; one that does not pass stays a draft and is named in the
 * run's articlesNote. Each document is its own ChangeSet, so one bad
 * article never holds back the rest.
 *
 * A document is identified by its key (stored in the revision's aiContext):
 * the race recap and season summary are the race's and season's own
 * documents; news articles are found again by key, so writing the articles
 * a second time revises them instead of duplicating them. Articles written
 * from an earlier simulation of the same race that this one does not
 * support any more (a rivalry that no longer met, a first win that is no
 * longer a win) are unpublished.
 */

const ENTRY_INCLUDE = {
  driver: { select: { id: true, slug: true, firstName: true, lastName: true, suffix: true } },
  team: { select: { id: true, name: true } },
  manufacturer: { select: { name: true } },
} as const;

type RaceRow = Prisma.RaceGetPayload<{
  include: {
    track: { select: { id: true; name: true; city: true; state: true } };
    layout: { select: { lengthMiles: true; surface: true } };
    season: { select: { year: true; series: { select: { isPremier: true } } } };
    entries: { include: typeof ENTRY_INCLUDE };
    leadSegments: { include: { entry: { select: { driverId: true } } } };
  };
}>;

const RACE_INCLUDE = {
  track: { select: { id: true, name: true, city: true, state: true } },
  layout: { select: { lengthMiles: true, surface: true } },
  season: { select: { year: true, series: { select: { isPremier: true } } } },
  entries: { include: ENTRY_INCLUDE },
  leadSegments: { include: { entry: { select: { driverId: true } } } },
} as const;

const dayText = (r: { date: Date | null; datePrecision: DatePrecision }) => (r.date && r.datePrecision === "DAY" ? formatPartialDate(r.date, "DAY") : null);
/** A day by which a race of unknown day had been run: the day before the season's next race whose day is known, or the end of the year. */
function newsDate(r: { sequence: number; datePrecision: DatePrecision; date: Date | null; season: { year: number } }, all: { sequence: number; date: Date | null; datePrecision: DatePrecision }[]) {
  if (r.datePrecision === "DAY" && r.date) return iso(r.date);
  const next = all.find((x) => x.sequence > r.sequence && x.date && x.datePrecision === "DAY");
  return next ? iso(new Date(next.date!.getTime() - 86_400_000)) : `${r.season.year}-12-31`;
}
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

function toNRace(r: RaceRow, events: NEvent[]): NRace {
  const poleEntry = r.entries.find((e) => e.id === r.poleEntryId);
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    trackId: r.track.id,
    trackName: r.track.name,
    place: [r.track.city, r.track.state].filter(Boolean).join(", ") || null,
    seasonId: r.seasonId,
    year: r.season.year,
    series: kindOf(r.season.series),
    round: r.round,
    // Only a day that is known is printed.
    date: r.datePrecision === "DAY" ? iso(r.date) : null,
    dateText: dayText(r),
    scheduledLaps: r.scheduledLaps,
    actualLaps: r.actualLaps,
    shortenedReason: r.shortenedReason,
    lengthMiles: r.layout?.lengthMiles != null ? Number(r.layout.lengthMiles) : null,
    surface: r.layout?.surface ?? null,
    marginLaps: r.marginLaps,
    marginSeconds: r.marginSeconds != null ? Number(r.marginSeconds) : null,
    poleId: poleEntry?.driverId ?? null,
    poleSpeed: poleEntry?.qualifyingSpeedMph != null ? Number(poleEntry.qualifyingSpeedMph) : null,
    cautions: r.cautions,
    entries: r.entries.map((e) => ({
      personId: e.driverId,
      slug: e.driver?.slug ?? null,
      name: e.driver ? displayName(e.driver) : (e.recordedDriverName ?? "Unknown driver"),
      last: e.driver ? e.driver.lastName : (e.recordedDriverName ?? "Unknown").split(" ").pop()!,
      carNumber: e.carNumber,
      teamId: e.teamId,
      teamName: e.team?.name ?? null,
      makeName: e.manufacturer?.name ?? null,
      start: e.startPosition,
      finish: e.finishPosition,
      laps: e.lapsCompleted,
      lapsLed: e.lapsLed ?? 0,
      status: e.finishStatusText,
      category: e.finishStatusCategory,
      outcome: e.entryOutcome,
      // The archive keeps it as the finishing status; the run's events say it too.
      fatal: e.finishStatusText === "Fatal accident" || events.some((x) => x.type === "FATALITY" && !!e.driverId && x.personIds.includes(e.driverId)),
    })),
    segments: r.leadSegments.map((s) => ({ personId: s.entry.driverId, fromLap: s.fromLap, toLap: s.toLap })),
    events,
  };
}

/** The simulation's events for one race, with car keys turned into people. */
function eventsOf(report: SimulationReport, key: string, entryPerson: Map<string, string | null>): NEvent[] {
  const sim = report.races.find((r) => r.key === key);
  if (!sim) return [];
  const person = (carKey: string) => (carKey.startsWith("e") ? (entryPerson.get(carKey.slice(1)) ?? null) : null);
  // A driver taken out of the race since then was not part of it.
  const entered = new Set(entryPerson.values());
  return sim.events.filter((e) => !e.personIds.length || e.personIds.some((id) => entered.has(id))).map((e) => ({
    lap: e.lap,
    type: e.type,
    classification: e.classification,
    personIds: e.personIds.filter((id) => entered.has(id)),
    reason: typeof e.context.reason === "string" ? e.context.reason : null,
    retired: (Array.isArray(e.effects.retired) ? (e.effects.retired as string[]) : e.effects.retired === true ? e.carKeys : []).map(person).filter((x): x is string => !!x),
  }));
}

async function standingsAfter(raceId: string): Promise<NStanding[]> {
  const rows = await db.standingsRow.findMany({ where: { raceId, championship: "DRIVER" }, orderBy: { position: "asc" }, take: 10 });
  const people = await db.person.findMany({ where: { id: { in: rows.map((r) => r.driverId).filter((x): x is string => !!x) } }, select: { id: true, slug: true, firstName: true, lastName: true, suffix: true } });
  const byId = new Map(people.map((p) => [p.id, p]));
  return rows
    .filter((r) => r.driverId && byId.has(r.driverId))
    .map((r) => {
      const p = byId.get(r.driverId!)!;
      return { personId: p.id, slug: p.slug, name: displayName(p), last: p.lastName, position: r.position, points: Number(r.points), wins: r.wins };
    });
}

async function rivalriesIn(year: number): Promise<NRivalry[]> {
  const rows = await db.driverRelationship.findMany({
    where: { decision: "APPROVED", status: "ACTIVE", type: { in: RIVALRY_TYPES as never[] }, startYear: { lte: year }, OR: [{ endYear: null }, { endYear: { gte: year } }] },
    select: { driverAId: true, driverBId: true, type: true, startYear: true },
    orderBy: { createdAt: "asc" },
  });
  const out: NRivalry[] = rows.map((r) => ({ aId: r.driverAId, bId: r.driverBId, type: r.type, startYear: r.startYear }));
  // Approved rivalry storylines count too, for pairs of their drivers with no relationship record.
  const stories = await db.storyline.findMany({
    where: { kind: "RIVALRY", decision: "APPROVED", startYear: { lte: year }, OR: [{ endYear: null }, { endYear: { gte: year } }] },
    select: { startYear: true, links: { where: { personId: { not: null } }, select: { personId: true } } },
    orderBy: { createdAt: "asc" },
  });
  const known = (a: string, b: string) => out.some((r) => (r.aId === a && r.bId === b) || (r.aId === b && r.bId === a));
  for (const st of stories) {
    const ids = [...new Set(st.links.map((l) => l.personId!))];
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) if (!known(ids[i]!, ids[j]!)) out.push({ aId: ids[i]!, bId: ids[j]!, type: "RIVALRY", startYear: st.startYear });
  }
  return out;
}

/** Everything the newsroom writes for these races (and their seasons, when complete). */
export async function newsFor(raceIds: string[], report: SimulationReport | null, keyOfRace: Map<string, string>): Promise<GeneratedDoc[]> {
  const races = await db.race.findMany({ where: { id: { in: raceIds } }, select: { seasonId: true }, distinct: ["seasonId"] });
  const docs: GeneratedDoc[] = [];
  for (const { seasonId } of races) {
    const season = await db.season.findUniqueOrThrow({ where: { id: seasonId }, select: { id: true, year: true, status: true, seriesId: true, series: { select: { isPremier: true } } } });
    const all = (await db.race.findMany({ where: { seasonId }, include: RACE_INCLUDE, orderBy: { sequence: "asc" } })) as RaceRow[];
    const rivalries = await rivalriesIn(season.year);
    const published = all.filter((r) => r.resultsState === "PUBLISHED");
    const nRaces = new Map(
      all.map((r) => {
        const entryPerson = new Map(r.entries.map((e) => [e.id, e.driverId]));
        const key = keyOfRace.get(r.id);
        return [r.id, { ...toNRace(r, report && key ? eventsOf(report, key, entryPerson) : []), newsDate: newsDate(r, all) }];
      }),
    );
    // Earlier wins, to tell a first career win.
    const winners = published.map((r) => r.entries.find((e) => e.finishPosition === 1)?.driverId).filter((x): x is string => !!x);
    const priorWins = await db.entryStat.findMany({ where: { isWin: true, seriesId: season.seriesId, driverId: { in: winners }, seasonId: { not: seasonId } }, select: { driverId: true, raceId: true } });
    const earlierSeasonWins = new Set<string>();
    if (priorWins.length) {
      const seasons = await db.race.findMany({ where: { id: { in: priorWins.map((w) => w.raceId) } }, select: { id: true, season: { select: { year: true } } } });
      const year = new Map(seasons.map((s) => [s.id, s.season.year]));
      for (const w of priorWins) if ((year.get(w.raceId) ?? 9999) < season.year) earlierSeasonWins.add(w.driverId!);
    }

    for (const r of all) {
      if (!raceIds.includes(r.id) || r.resultsState !== "PUBLISHED") continue;
      const idx = all.indexOf(r);
      const winnerId = r.entries.find((e) => e.finishPosition === 1)?.driverId ?? null;
      const earlier = published.filter((x) => all.indexOf(x) < idx);
      const firstWin = !!winnerId && !earlierSeasonWins.has(winnerId) && !earlier.some((x) => x.entries.some((e) => e.finishPosition === 1 && e.driverId === winnerId));
      const prevPoints = [...earlier].reverse().find((x) => x.round != null);
      const previousLeaderId = prevPoints ? ((await standingsAfter(prevPoints.id))[0]?.personId ?? null) : null;
      const headToHead: Record<string, [number, number]> = {};
      for (const rv of rivalries) {
        const h: [number, number] = [0, 0];
        for (const x of earlier) {
          const a = x.entries.find((e) => e.driverId === rv.aId && e.startPosition != null);
          const b = x.entries.find((e) => e.driverId === rv.bId && e.startPosition != null);
          if (!a || !b) continue;
          if ((a.finishPosition ?? 999) < (b.finishPosition ?? 999)) h[0]++;
          else if ((b.finishPosition ?? 999) < (a.finishPosition ?? 999)) h[1]++;
        }
        headToHead[`${rv.aId}|${rv.bId}`] = h;
      }
      const next = all[idx + 1];
      docs.push(
        ...raceDocs({
          race: nRaces.get(r.id)!,
          standings: r.round != null ? await standingsAfter(r.id) : [],
          previousLeaderId,
          firstWin,
          rivalries,
          headToHead,
          next: next ? { name: next.name, trackName: next.track.name, dateText: dayText(next) } : null,
          lastOfSeason: idx === all.length - 1,
        }),
      );
    }

    // The season recap, once every race of the season has its results.
    const done = all.length > 0 && all.every((r) => r.resultsState === "PUBLISHED" || r.status === "CANCELLED");
    if (done) {
      const pointsRaces = published.filter((r) => r.round != null);
      const rounds: NSeasonInput["rounds"] = [];
      for (const r of pointsRaces) {
        const top = (await standingsAfter(r.id))[0];
        if (top) rounds.push({ round: r.round!, leaderId: top.personId, leaderName: top.name });
      }
      const last = pointsRaces[pointsRaces.length - 1];
      const final = last ? await standingsAfter(last.id) : [];
      const people: NSeasonInput["people"] = {};
      for (const r of published) for (const e of r.entries) if (e.driver) people[e.driver.id] = { name: displayName(e.driver), slug: e.driver.slug };
      docs.push(
        ...seasonDocs({
          year: season.year,
          series: kindOf(season.series),
          seasonId: season.id,
          complete: season.status === "COMPLETE",
          races: published.map((r) => {
            const w = r.entries.find((e) => e.finishPosition === 1);
            return { race: nRaces.get(r.id)!, winnerId: w?.driverId ?? null, winnerName: w?.driver ? displayName(w.driver) : null };
          }),
          rounds,
          final,
          rivalries,
          people,
        }),
      );
    }
  }
  return docs;
}

type Outcome = { key: string; title: string; documentId: string; published: boolean; problems: string[] };

/** Find the document a generated key belongs to (or null: a new one). */
export async function existingDocument(tx: Tx, d: GeneratedDoc) {
  if (d.kind === "RACE_RECAP") return tx.contentDocument.findFirst({ where: { kind: "RACE_RECAP", raceId: d.raceId } });
  if (d.kind === "SEASON_SUMMARY") return tx.contentDocument.findFirst({ where: { kind: "SEASON_SUMMARY", seasonId: d.seasonId } });
  const rev = await tx.contentRevision.findFirst({ where: { aiContext: { path: ["articleKey"], equals: d.key } }, orderBy: { createdAt: "desc" }, select: { documentId: true } });
  return rev ? tx.contentDocument.findUnique({ where: { id: rev.documentId } }) : null;
}

/** Where a generated article comes from: an approved simulation, or an approved storyline. */
export type NewsSource = { runId: string } | { storylineId: string } | { proposalId: string };

export async function writeDocument(actor: Actor, source: NewsSource, d: GeneratedDoc, publish: boolean, checks: unknown, snapshot: unknown): Promise<string> {
  const from = "runId" in source ? "the approved simulation" : "storylineId" in source ? "the approved storyline" : "an approved proposal";
  return audited(actor, `${publish ? "Published" : "Drafted"} from ${from}: ${d.title}`, async (tx, log: ChangeLog) => {
    let doc = await existingDocument(tx, d);
    const meta = {
      title: d.title,
      subtitle: d.subtitle,
      inUniverseDate: d.date ? new Date(`${d.date}T00:00:00Z`) : null,
      ...(d.kind === "ARTICLE" ? { category: d.category, tags: d.tags } : {}),
    };
    if (!doc) {
      const slug = d.kind === "ARTICLE" ? await resolveSlug(tx, "contentDocument", null, d.slugHint ?? d.title) : null;
      doc = await tx.contentDocument.create({ data: { kind: d.kind, slug, raceId: d.kind === "RACE_RECAP" ? d.raceId : null, seasonId: d.kind === "SEASON_SUMMARY" ? d.seasonId : null, ...meta } });
      await log.created("ContentDocument", doc);
    } else {
      const after = await tx.contentDocument.update({ where: { id: doc.id }, data: meta });
      await log.updated("ContentDocument", doc, after);
      doc = after;
    }
    // Related records: exactly the ones the text is about.
    const key = (r: Record<string, unknown>) => ["personId", "teamId", "trackId", "manufacturerId", "raceId", "seasonId"].map((k) => r[k] ?? "").join("|");
    const want = new Map(d.relations.map((r) => [key(r), r]));
    for (const e of await tx.contentRelation.findMany({ where: { documentId: doc.id } })) {
      if (want.has(key(e))) want.delete(key(e));
      else {
        await tx.contentRelation.delete({ where: { id: e.id } });
        await log.deleted("ContentRelation", e);
      }
    }
    for (const r of want.values()) {
      const row = await tx.contentRelation.create({ data: { documentId: doc.id, ...r } });
      await log.created("ContentRelation", row);
    }
    // Open drafts are kept in the history, superseded by this text (a generated one nobody approved can only be marked rejected).
    for (const r of await tx.contentRevision.findMany({ where: { documentId: doc.id, status: { in: ["DRAFT", "PENDING_REVIEW"] } } })) {
      const after = await tx.contentRevision.update({ where: { id: r.id }, data: { status: r.origin === "AI_ASSISTED" && !r.approvedAt ? "REJECTED" : "SUPERSEDED" } });
      await log.updated("ContentRevision", r, after);
    }
    const rev = await tx.contentRevision.create({
      data: {
        documentId: doc.id,
        body: composeBody(d.kind, d.sections),
        sections: d.sections,
        summary: "runId" in source ? "Written from the approved simulation's results" : "storylineId" in source ? "Written from the approved storyline and its beats" : "Written from an approved proposal",
        origin: "AI_ASSISTED",
        status: publish ? "PUBLISHED" : "DRAFT",
        authorId: actor.id,
        ...(publish ? { approvedById: actor.id, approvedAt: new Date() } : {}),
        checks: checks as Prisma.InputJsonValue,
        aiContext: { mode: "runId" in source ? "simulation" : "storylineId" in source ? "storyline" : "proposal", provider: "newsroom", ...source, articleKey: d.key, raceId: d.raceId, seasonId: d.seasonId, generatedAt: new Date().toISOString() },
      },
    });
    await log.created("ContentRevision", rev);
    if (publish) {
      if (doc.publishedRevisionId) {
        const prev = await tx.contentRevision.findUniqueOrThrow({ where: { id: doc.publishedRevisionId } });
        const prevAfter = await tx.contentRevision.update({ where: { id: prev.id }, data: { status: "SUPERSEDED" } });
        await log.updated("ContentRevision", prev, prevAfter);
      }
      const after = await tx.contentDocument.update({
        where: { id: doc.id },
        data: { publishedRevisionId: rev.id, factSnapshot: snapshot as Prisma.InputJsonValue, factCheckedAt: new Date(), needsReview: false },
      });
      await log.updated("ContentDocument", doc, after);
      for (const f of await tx.contentReviewFlag.findMany({ where: { documentId: doc.id, resolvedAt: null } })) {
        const fa = await tx.contentReviewFlag.update({ where: { id: f.id }, data: { resolvedAt: new Date(), resolvedById: actor.id, resolution: `Rewritten from ${from}.` } });
        await log.updated("ContentReviewFlag", f, fa);
      }
    }
    return doc.id;
  });
}

export function docInput(d: GeneratedDoc, id?: string): DocInput {
  return {
    id,
    kind: d.kind,
    title: d.title,
    subtitle: d.subtitle,
    sections: d.sections,
    date: d.date ? new Date(`${d.date}T00:00:00Z`) : null,
    raceId: d.kind === "RACE_RECAP" ? d.raceId : null,
    seasonId: d.kind === "SEASON_SUMMARY" ? d.seasonId : null,
    personId: null,
    teamId: null,
    trackId: null,
    manufacturerId: null,
    relations: d.relations,
  };
}

/** Write (or rewrite) and publish the news for an approved run that is in the archive. */
export async function publishRunNews(actor: Actor, runId: string): Promise<{ outcomes: Outcome[]; unpublished: number }> {
  const run = await db.simulationRun.findUniqueOrThrow({ where: { id: runId }, select: { status: true, appliedAt: true, inputSnapshot: true, report: true } });
  if (run.status !== "APPROVED" || !run.appliedAt) throw new DomainError("Articles are written for an approved simulation once it is in the archive.");
  const snap = run.inputSnapshot as unknown as SimulationSnapshot;
  const report = run.report as unknown as SimulationReport;
  const keyOfRace = new Map(snap.races.filter((r) => r.config.archiveRaceId).map((r) => [r.config.archiveRaceId!, r.config.key]));
  const raceIds = [...keyOfRace.keys()];
  const generated = await newsFor(raceIds, report, keyOfRace);

  const outcomes: Outcome[] = [];
  // Writing articles changes no season, team or champion: those lookups are read once for all of them.
  const u = await universeOf(db);
  const shared = await loadSharedFacts(db);
  for (const d of generated) {
    const a = await analyzeDocument(db, docInput(d), u, shared);
    const problems = a.check.issues.filter((i) => i.level === "error").map((i) => i.message);
    const id = await writeDocument(actor, { runId }, d, problems.length === 0, checksJson(a.check), a.snapshot);
    outcomes.push({ key: d.key, title: d.title, documentId: id, published: problems.length === 0, problems });
  }

  // Articles an earlier simulation of these races published that this one no longer supports.
  const keys = new Set(generated.map((d) => d.key));
  const stale = await db.contentRevision.findMany({
    where: { status: "PUBLISHED", publishedFor: { isNot: null }, OR: raceIds.map((id) => ({ aiContext: { path: ["raceId"], equals: id } })) },
    select: { id: true, documentId: true, aiContext: true },
  });
  let unpublished = 0;
  for (const s of stale) {
    const k = (s.aiContext as { articleKey?: string } | null)?.articleKey;
    if (!k || keys.has(k) || k.startsWith("recap:")) continue;
    await audited(actor, "Unpublished an article the new simulation no longer supports", async (tx, log) => {
      const doc = await tx.contentDocument.findUniqueOrThrow({ where: { id: s.documentId } });
      const rev = await tx.contentRevision.findUniqueOrThrow({ where: { id: s.id } });
      const docAfter = await tx.contentDocument.update({ where: { id: doc.id }, data: { publishedRevisionId: null } });
      const revAfter = await tx.contentRevision.update({ where: { id: rev.id }, data: { status: "SUPERSEDED" } });
      await log.updated("ContentDocument", doc, docAfter);
      await log.updated("ContentRevision", rev, revAfter);
    });
    unpublished++;
  }

  const drafts = outcomes.filter((o) => !o.published);
  await db.simulationRun.update({
    where: { id: runId },
    data: { articlesAt: new Date(), articlesNote: drafts.length ? `Kept as drafts (the fact check found problems): ${drafts.map((o) => `${o.title} — ${o.problems.slice(0, 2).join(" ")}`).join(" | ")}`.slice(0, 2000) : null },
  });
  return { outcomes, unpublished };
}

/** After approval: write the news, never failing the approval (the results are already in). */
export async function publishRunNewsSafely(actor: Actor, runId: string) {
  try {
    return await publishRunNews(actor, runId);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.simulationRun.update({ where: { id: runId }, data: { articlesNote: `Writing the articles stopped: ${msg}`.slice(0, 2000) } }).catch(() => {});
    return null;
  }
}
