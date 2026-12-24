import "server-only";
import { z } from "zod";
import { db, type Tx } from "@/lib/db";
import { displayName } from "@/lib/format";
import { DomainError, optId, optText } from "@/lib/validation/form";
import { analyzeDocument, checksJson } from "@/editorial/analyze";
import { composeBody } from "@/editorial/sections";
import { flagStaleContent } from "@/editorial/stale";
import type { SimulationReport, SimulationSnapshot } from "@/simulation/run";
import { analyzeOneRace } from "@/stats/db";
import { audited, type Actor } from "./audit";
import { assertSeasonWritable } from "./seasons";
import { docInput, newsFor, writeDocument } from "./sim-news";

/**
 * Change a driver's car number, team or make in every race of a season at
 * once (or only in the races with one of their rides). Results, positions and
 * laps are never touched. Later seasons are not changed.
 */

/** A ride: one team and number a driver used in the season. */
export const rideKey = (e: { teamId: string | null; carNumber: string | null }) => `${e.teamId ?? ""}|${e.carNumber ?? ""}`;

export const seasonRideSchema = z
  .object({
    /** "ALL" or a rideKey. */
    races: z.string().min(1),
    carNumber: optText(8),
    teamId: optId(),
    manufacturerId: optId(),
    /** When another driver already runs the number: refuse, or trade numbers in those races. */
    onTaken: z.enum(["STOP", "SWAP"]).default("STOP"),
  })
  .refine((v) => v.carNumber || v.teamId || v.manufacturerId, { message: "Enter a new number, team or make", path: ["carNumber"] });

export type SeasonRideChange = z.infer<typeof seasonRideSchema>;

const nameOf = (e: { driver: Parameters<typeof displayName>[0] | null; recordedDriverName: string | null }) => (e.driver ? displayName(e.driver) : (e.recordedDriverName ?? "an unnamed driver"));

/** Every driver entered in the season with their rides, most races first. */
export async function seasonRides(seasonId: string, personId?: string) {
  const entries = await db.raceEntry.findMany({
    where: { race: { seasonId }, driverId: personId ?? { not: null } },
    select: {
      id: true, driverId: true, teamId: true, carNumber: true, finishPosition: true,
      driver: true, team: { select: { name: true } }, manufacturer: { select: { name: true } },
      race: { select: { id: true, name: true, sequence: true, resultsState: true } },
    },
    orderBy: { race: { sequence: "asc" } },
  });
  type Entry = (typeof entries)[number];
  const drivers = new Map<string, { id: string; name: string; entries: Entry[]; rides: Map<string, { key: string; teamName: string | null; carNumber: string | null; makes: Set<string>; races: number }> }>();
  for (const e of entries) {
    const d = drivers.get(e.driverId!) ?? { id: e.driverId!, name: displayName(e.driver!), entries: [] as Entry[], rides: new Map() };
    drivers.set(d.id, d);
    d.entries.push(e);
    const key = rideKey(e);
    const ride = d.rides.get(key) ?? { key, teamName: e.team?.name ?? null, carNumber: e.carNumber, makes: new Set<string>(), races: 0 };
    d.rides.set(key, ride);
    ride.races++;
    if (e.manufacturer) ride.makes.add(e.manufacturer.name);
  }
  return [...drivers.values()]
    .map((d) => ({ ...d, rides: [...d.rides.values()].sort((a, b) => b.races - a.races) }))
    .sort((a, b) => b.entries.length - a.entries.length || a.name.localeCompare(b.name));
}

export const rideLabel = (r: { carNumber: string | null; teamName: string | null; races: number }) => `${r.carNumber ? `#${r.carNumber}` : "No number"}, ${r.teamName ?? "no team"} (${r.races} ${r.races === 1 ? "race" : "races"})`;

/** What the articles still need after a change is saved. */
export interface RideFollowUp { changeSetId: string; raceIds: string[]; /** Numbers, teams and makes that were replaced. */ words: string[]; /** A driver was removed: places changed too, in the season as well. */ removed?: boolean; seasonId?: string }

export async function changeSeasonRide(actor: Actor, seasonId: string, personId: string, c: SeasonRideChange, reason: string | null): Promise<RideFollowUp> {
  const [person, season] = await Promise.all([db.person.findUnique({ where: { id: personId } }), db.season.findUnique({ where: { id: seasonId }, select: { year: true } })]);
  if (!person || !season) throw new DomainError("That driver or season no longer exists.");
  let published: string[] = [];
  return audited(
    actor,
    `Changed ${displayName(person)}'s ride in the ${season.year} season`,
    async (tx, log) => {
      await assertSeasonWritable(tx, seasonId);
      const team = c.teamId ? await tx.team.findUnique({ where: { id: c.teamId }, select: { name: true, closedAfterYear: true } }) : null;
      if (c.teamId && !team) throw new DomainError("That team is no longer in the register.", { teamId: ["Choose a team"] });
      if (team?.closedAfterYear != null && season.year > team.closedAfterYear) throw new DomainError(`${team.name} closed after the ${team.closedAfterYear} season.`, { teamId: ["Closed by this season"] });
      const all = await field(tx, seasonId);
      const mine = all.filter((e) => e.driverId === personId && (c.races === "ALL" || rideKey(e) === c.races));
      if (!mine.length) throw new DomainError("None of the driver's races match any more. Reload the page.", { races: ["Reload the page"] });
      const byRace = new Map<string, typeof all>();
      for (const e of all) byRace.set(e.raceId, [...(byRace.get(e.raceId) ?? []), e]);

      const updates = new Map<string, { entry: (typeof all)[number]; data: { carNumber?: string | null; teamId?: string; manufacturerId?: string; carModelId?: null; sponsor?: string | null; crewChiefId?: string | null } }>();
      const taken = new Map<string, number>();
      for (const e of mine) {
        const others = byRace.get(e.raceId)!.filter((o) => o.driverId !== personId);
        const data: NonNullable<ReturnType<typeof updates.get>>["data"] = {};
        if (c.carNumber && c.carNumber !== e.carNumber) {
          data.carNumber = c.carNumber;
          for (const o of others) {
            if (o.carNumber !== c.carNumber || o.entryOutcome === "WITHDRAWN") continue;
            taken.set(nameOf(o), (taken.get(nameOf(o)) ?? 0) + 1);
            updates.set(o.id, { entry: o, data: { carNumber: e.carNumber } });
          }
        }
        if (c.teamId && c.teamId !== e.teamId) {
          // The sponsor and crew chief belong to the team: take the new team's, if it has a car in the race.
          const mate = others.find((o) => o.teamId === c.teamId);
          Object.assign(data, { teamId: c.teamId, sponsor: mate?.sponsor ?? null, crewChiefId: mate?.crewChiefId ?? null });
        }
        if (c.manufacturerId && c.manufacturerId !== e.manufacturerId) Object.assign(data, { manufacturerId: c.manufacturerId, carModelId: null });
        if (Object.keys(data).length) updates.set(e.id, { entry: e, data });
      }
      if (!updates.size) throw new DomainError("The driver already has that number, team and make in those races. Nothing was changed.");
      if (taken.size && c.onTaken === "STOP") {
        const who = [...taken].map(([n, k]) => `${n} (${k} ${k === 1 ? "race" : "races"})`);
        throw new DomainError(`#${c.carNumber} is already used by ${who.slice(0, 5).join(", ")}${who.length > 5 ? ` and ${who.length - 5} more` : ""}. Nothing was changed. Choose another number, or choose to trade numbers.`, { onTaken: ["The number is taken: trade, or pick another"] });
      }
      published = [...new Set([...updates.values()].map((u) => u.entry).filter((e) => e.race.resultsState === "PUBLISHED").map((e) => e.raceId))];
      if (published.length && !reason) throw new DomainError("Some of these races have published results. Give a reason for the change.", { _reason: ["Explain what is being changed and why"] });

      for (const { entry, data } of updates.values()) {
        const { race: _r, driver: _d, team: _t, manufacturer: _m, ...before } = entry;
        void [_r, _d, _t, _m];
        const after = await tx.raceEntry.update({ where: { id: entry.id }, data: { ...data, canonStatus: entry.canonStatus === "INVENTED" ? "INVENTED" : "ALTERED" } });
        await log.updated("RaceEntry", before, after);
      }
      for (const raceId of published) {
        const errors = (await analyzeOneRace(tx, raceId))?.analysis.stat.issues.filter((i) => i.level === "error").map((i) => i.message) ?? [];
        if (errors.length) throw new DomainError(`Published results must stay valid. Nothing was changed:\n• ${errors.join("\n• ")}`);
      }
      const words = new Set<string>();
      for (const { entry, data } of updates.values()) {
        if (data.carNumber !== undefined && entry.carNumber) words.add(`No. ${entry.carNumber}`);
        if (data.teamId && entry.team) words.add(entry.team.name);
        if (data.manufacturerId && entry.manufacturer) words.add(entry.manufacturer.name);
      }
      return { changeSetId: log.changeSetId, raceIds: published, words: [...words] };
    },
    { reason, rebuildStats: async () => published.length > 0, checkContentLater: true },
  );
}

const field = (tx: Tx, seasonId: string) => tx.raceEntry.findMany({ where: { race: { seasonId } }, include: { race: { select: { resultsState: true } }, driver: true, team: { select: { name: true } }, manufacturer: { select: { name: true } } } });

/**
 * After the change is saved: articles the newsroom wrote that name a replaced
 * number, team or make are written again from the new facts. Articles a person
 * edited are never overwritten; they are flagged for review instead.
 */
export async function followUpRideChange(actor: Actor, f: RideFollowUp): Promise<{ rewritten: number; flagged: number }> {
  let rewritten = 0;
  let flagged = 0;
  if (!f.raceIds.length) return { rewritten, flagged };
  const docs = await db.contentDocument.findMany({
    where: { publishedRevisionId: { not: null }, OR: [{ raceId: { in: f.raceIds } }, { relations: { some: { raceId: { in: f.raceIds } } } }, ...(f.removed && f.seasonId ? [{ seasonId: f.seasonId }, { relations: { some: { seasonId: f.seasonId } } }] : [])] },
    select: { id: true, title: true, subtitle: true, publishedRevision: { select: { body: true, aiContext: true } } },
  });
  const flag = async (documentId: string) => {
    const reason = f.removed ? `${f.words[0]} was removed from these results. This article still names them.` : "A driver's number, team or make was changed for the season. This article may name the old one.";
    await db.$transaction([
      db.contentReviewFlag.create({ data: { documentId, reason, details: [], changeSetId: f.changeSetId } }),
      db.contentDocument.update({ where: { id: documentId }, data: { needsReview: true } }),
    ]);
    flagged++;
  };
  const names = f.words.map((w) => new RegExp(`(?<![\\w])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`));
  const isNamed = (d: (typeof docs)[number]) => names.some((n) => n.test([d.title, d.subtitle ?? "", d.publishedRevision?.body ?? ""].join("\n")));
  const byRun = new Map<string, Map<string, (typeof docs)[number]>>();
  for (const d of docs) {
    const named = isNamed(d);
    if (!named && !f.removed) continue;
    const ai = d.publishedRevision?.aiContext as { provider?: string; runId?: string; articleKey?: string; raceId?: string | null } | null;
    if (ai?.provider === "newsroom" && ai.runId && ai.articleKey) {
      byRun.set(ai.runId, (byRun.get(ai.runId) ?? new Map()).set(ai.articleKey, d));
      continue;
    }
    if (named) await flag(d.id);
  }
  for (const [runId, wanted] of byRun) {
    const run = await db.simulationRun.findUnique({ where: { id: runId }, select: { inputSnapshot: true, report: true } });
    if (!run) {
      if (f.removed) for (const d of wanted.values()) if (isNamed(d)) await flag(d.id);
      continue;
    }
    const snap = run.inputSnapshot as unknown as SimulationSnapshot;
    const keys = new Map(snap.races.filter((r) => r.config.archiveRaceId).map((r) => [r.config.archiveRaceId!, r.config.key]));
    for (const d of await newsFor([...keys.keys()].filter((id) => f.raceIds.includes(id)), run.report as unknown as SimulationReport, keys)) {
      const old = wanted.get(d.key);
      wanted.delete(d.key);
      if (!old || (old.publishedRevision?.body === composeBody(d.kind, d.sections) && old.title === d.title && old.subtitle === d.subtitle)) continue;
      const a = await analyzeDocument(db, docInput(d, old.id));
      const ok = !a.check.issues.some((i) => i.level === "error");
      await writeDocument(actor, { runId }, d, ok, checksJson(a.check), a.snapshot);
      rewritten++;
    }
    // Articles there is no longer a reason to write (about the driver, say) are for the owner to look at.
    if (f.removed) for (const d of wanted.values()) if (isNamed(d)) await flag(d.id);
  }
  flagged += (await flagStaleContent(db, { changeSetId: f.changeSetId })).flagged.length;
  return { rewritten, flagged };
}
