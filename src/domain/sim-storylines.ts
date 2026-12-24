import "server-only";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { kindOf } from "@/lib/series";
import { displayName } from "@/lib/format";
import { formStorylines, type FormRace, type FormStanding } from "@/simulation/storyline-form";
import { RIVALRY_TYPES } from "@/editorial/sim-news";
import type { SimulationReport, SimulationSnapshot } from "@/simulation/run";
import { audited, type Actor } from "./audit";

/**
 * Storylines formed by an approved simulation once it is in the archive
 * (src/simulation/storyline-form.ts decides which). Each is created as a
 * PROPOSED storyline — not canon until approved — with the drivers it
 * involves, the season and races, and its first beat. One ChangeSet each.
 * A storyline already formed (approved, proposed or rejected) is never formed
 * again. Returns the number formed.
 */
export async function formRunStorylines(actor: Actor, runId: string): Promise<number> {
  const run = await db.simulationRun.findUniqueOrThrow({ where: { id: runId }, select: { id: true, title: true, status: true, appliedAt: true, inputSnapshot: true, report: true } });
  if (run.status !== "APPROVED" || !run.appliedAt || !run.report) return 0;
  const snap = run.inputSnapshot as unknown as SimulationSnapshot;
  const report = run.report as unknown as SimulationReport;
  const raceIds = snap.races.map((r) => r.config.archiveRaceId).filter((x): x is string => !!x);
  if (!raceIds.length) return 0;

  const rows = await db.race.findMany({
    where: { id: { in: raceIds } },
    orderBy: [{ date: "asc" }, { sequence: "asc" }],
    select: {
      id: true,
      name: true,
      date: true,
      datePrecision: true,
      seasonId: true,
      season: { select: { year: true, status: true, seriesId: true, series: { select: { isPremier: true } } } },
      track: { select: { name: true } },
      entries: { select: { id: true, driverId: true, finishPosition: true, lapsLed: true, recordedDriverName: true, driver: { select: { firstName: true, lastName: true, suffix: true } } } },
    },
  });
  if (!rows.length) return 0;
  const year = rows[0]!.season.year;
  const seasonId = rows[0]!.seasonId;
  // Firsts, starts and titles are counted within the series the run belongs to.
  const { seriesId } = rows[0]!.season;
  const keyOf = new Map(snap.races.map((r) => [r.config.archiveRaceId, r.config.key]));

  const races: FormRace[] = rows.map((r) => {
    const sim = report.races.find((x) => x.key === keyOf.get(r.id));
    const entryPerson = new Map(r.entries.map((e) => [e.id, e.driverId]));
    return {
      id: r.id,
      name: r.name,
      where: r.name === r.track.name ? `at ${r.track.name}` : `in the ${r.name} at ${r.track.name}`,
      dateText: r.date && r.datePrecision === "DAY" ? formatPartialDate(r.date, "DAY") : null,
      results: r.entries.map((e) => ({ personId: e.driverId, name: e.driver ? displayName(e.driver) : (e.recordedDriverName ?? "Unknown driver"), finish: e.finishPosition, lapsLed: e.lapsLed ?? 0 })),
      events: (sim?.events ?? []).map((e) => ({
        type: e.type,
        lap: e.lap,
        personIds: e.personIds.length ? e.personIds : e.carKeys.map((k) => (k.startsWith("e") ? (entryPerson.get(k.slice(1)) ?? null) : null)).filter((x): x is string => !!x),
        position: typeof e.context.position === "number" ? e.context.position : null,
      })),
    };
  });

  // First career wins: the driver's earliest win in the archive is a race of this run.
  const winners = [...new Set(rows.flatMap((r) => r.entries.filter((e) => e.finishPosition === 1 && e.driverId).map((e) => e.driverId!)))];
  const wins = await db.entryStat.findMany({ where: { isWin: true, seriesId, driverId: { in: winners } }, select: { driverId: true, raceId: true } });
  const winRaces = await db.race.findMany({ where: { id: { in: [...new Set(wins.map((w) => w.raceId))] } }, select: { id: true, date: true, sequence: true, season: { select: { year: true } } } });
  const order = new Map(winRaces.map((r) => [r.id, [r.season.year, r.date?.getTime() ?? 0, r.sequence] as const]));
  const firstWins: Record<string, string> = {};
  for (const d of winners) {
    const first = wins
      .filter((w) => w.driverId === d)
      .sort((a, b) => {
        const [x, y] = [order.get(a.raceId)!, order.get(b.raceId)!];
        return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
      })[0];
    if (first && raceIds.includes(first.raceId)) firstWins[d] = first.raceId;
  }

  const earlierSeasonIds = (await db.season.findMany({ where: { seriesId, year: { lt: year } }, select: { id: true } })).map((x) => x.id);
  const starts = await db.entryStat.groupBy({ by: ["driverId"], where: { isStart: true, driverId: { in: Object.keys(firstWins) }, seasonId: { in: earlierSeasonIds } }, _count: { _all: true } });
  const earlierStarts: Record<string, number> = Object.fromEntries(starts.map((x) => [x.driverId!, x._count._all]));

  const seasonComplete = rows[0]!.season.status === "COMPLETE";
  const finals = seasonComplete ? await db.standingsRow.findMany({ where: { seasonId, championship: "DRIVER", isFinal: true, driverId: { not: null } }, orderBy: { position: "asc" }, take: 10 }) : [];
  const people = new Map((await db.person.findMany({ where: { id: { in: finals.map((f) => f.driverId!) } }, select: { id: true, firstName: true, lastName: true, suffix: true } })).map((p) => [p.id, displayName(p)]));
  const standings: FormStanding[] = finals.map((f) => ({ personId: f.driverId!, name: people.get(f.driverId!) ?? "Unknown driver", position: f.position, points: Number(f.points), wins: f.wins }));
  const earlierSeasons = await db.season.findMany({ where: { seriesId, year: { lt: year }, status: "COMPLETE" }, select: { id: true } });
  const earlier = await db.standingsRow.findMany({ where: { championship: "DRIVER", isFinal: true, position: 1, driverId: { not: null }, seasonId: { in: earlierSeasons.map((x) => x.id) } }, select: { driverId: true } });
  const seasonRaces = await db.race.count({ where: { seasonId, resultsState: "PUBLISHED", status: "COMPLETED" } });

  // Rivals already on record: rivalry storylines and relationships that are not rejected.
  const ids = [...new Set(races.flatMap((r) => r.results.map((c) => c.personId)).filter((x): x is string => !!x))];
  const known = new Set<string>();
  const stories = await db.storyline.findMany({ where: { kind: "RIVALRY", decision: { not: "REJECTED" }, links: { some: { personId: { in: ids } } } }, select: { links: { where: { personId: { not: null } }, select: { personId: true } } } });
  for (const s of stories) {
    const p = s.links.map((l) => l.personId!);
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) known.add([p[i]!, p[j]!].sort().join("|"));
  }
  const rels = await db.driverRelationship.findMany({ where: { decision: { not: "REJECTED" }, type: { in: RIVALRY_TYPES as never[] }, driverAId: { in: ids }, driverBId: { in: ids } }, select: { driverAId: true, driverBId: true } });
  for (const r of rels) known.add([r.driverAId, r.driverBId].sort().join("|"));

  // The newsroom's documents tell the story: the race report (else the recap), and the season recap.
  const reports = await db.contentRevision.findMany({ where: { aiContext: { path: ["articleKey"], string_starts_with: "report:" }, document: { publishedRevisionId: { not: null } } }, select: { documentId: true, aiContext: true } });
  const recaps = await db.contentDocument.findMany({ where: { kind: "RACE_RECAP", raceId: { in: raceIds } }, select: { id: true, raceId: true } });
  const raceDocs: Record<string, string> = {};
  for (const r of recaps) raceDocs[r.raceId!] = r.id;
  for (const r of reports) {
    const raceId = (r.aiContext as { raceId?: string }).raceId;
    if (raceId && raceIds.includes(raceId)) raceDocs[raceId] = r.documentId;
  }
  const seasonDoc = (await db.contentDocument.findFirst({ where: { kind: "SEASON_SUMMARY", seasonId }, select: { id: true } }))?.id ?? null;

  const formed = formStorylines({
    year,
    series: kindOf(rows[0]!.season.series),
    seasonComplete,
    season: snap.type === "SEASON",
    races,
    seasonRaces,
    firstWins,
    earlierStarts,
    standings,
    earlierChampions: earlier.map((e) => e.driverId!),
    knownRivals: [...known],
    raceDocs,
    seasonDoc,
  });

  // A new result for the same season (or race) replaces what an earlier run
  // formed and nobody has acted on: still proposed, not edited, no beats added.
  const stale = await db.storyline.findMany({
    where: {
      autoKey: { not: null },
      decision: "PROPOSED",
      sourceRunId: { not: run.id },
      ...(snap.type === "SEASON" ? { links: { some: { seasonId } } } : { OR: [{ links: { some: { raceId: { in: raceIds } } } }, { beats: { some: { raceId: { in: raceIds } } } }] }),
    },
    include: { links: true, beats: true },
  });
  for (const st of stale) {
    if (st.beats.length > 1 || st.updatedAt.getTime() - st.createdAt.getTime() > 5000) continue;
    await audited(actor, `Storyline withdrawn: a later simulation replaced the result it came from (${st.title})`, async (tx, log) => {
      const { links, beats, ...row } = st;
      for (const l of links) await log.deleted("StorylineLink", l);
      for (const b of beats) await log.deleted("StorylineBeat", b);
      await tx.storyline.delete({ where: { id: st.id } });
      await log.deleted("Storyline", row);
    });
  }

  let n = 0;
  for (const s of formed) {
    if (await db.storyline.findUnique({ where: { autoKey: s.autoKey }, select: { id: true } })) continue;
    await audited(actor, `Storyline formed by a simulation: ${s.title}`, async (tx, log) => {
      const row = await tx.storyline.create({
        data: {
          kind: s.kind,
          title: s.title,
          summary: s.summary,
          notes: `Formed automatically from the approved simulation "${run.title}". A proposal: approve, edit or reject it. Later simulations propose its next beats; nothing about what happens next is decided here.`,
          startYear: s.startYear,
          endYear: s.endYear,
          decision: "PROPOSED",
          autoKey: s.autoKey,
          sourceRunId: run.id,
        },
      });
      await log.created("Storyline", row);
      const links = [...s.people.map((p) => ({ personId: p.personId, role: p.role })), { seasonId, role: "season" }, ...s.raceIds.map((raceId) => ({ raceId, role: "race" }))];
      for (const l of links) {
        const link = await tx.storylineLink.create({ data: { storylineId: row.id, ...l } });
        await log.created("StorylineLink", link);
      }
      const beat = await tx.storylineBeat.create({ data: { storylineId: row.id, year: s.startYear, title: s.beat.title.slice(0, 300), description: s.beat.description.slice(0, 4000), raceId: s.beat.raceId, documentId: s.beat.documentId } });
      await log.created("StorylineBeat", beat);
    });
    n++;
  }
  return n;
}

/** As formRunStorylines, but a failure never undoes the approval: it is noted on the run. */
export async function formRunStorylinesSafely(actor: Actor, runId: string) {
  try {
    return await formRunStorylines(actor, runId);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const run = await db.simulationRun.findUnique({ where: { id: runId }, select: { articlesNote: true } });
    await db.simulationRun.update({ where: { id: runId }, data: { articlesNote: [run?.articlesNote, `Forming storylines stopped: ${msg}`].filter(Boolean).join("\n").slice(0, 2000) } }).catch(() => {});
    return null;
  }
}
