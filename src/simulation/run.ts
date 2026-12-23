import { safetyFactor, type AdoptedMeasure } from "./safety";
import { createHash } from "node:crypto";
import type { PointsRules } from "@/stats/rules";
import type { Issue } from "@/stats/types";
import { deriveProposals, type ProposalDraft } from "./consequences";
import type { ResolvedEra } from "./era";
import { scoreSimulatedRaces } from "./points";
import { simulateRace } from "./race";
import type { EffectiveRelationship, SnapStoryline } from "./relationships";
import { stableStringify } from "./rng";
import { MODEL_VERSION, type CarryState, type RaceSimResult, type SimCar, type SimRaceConfig } from "./types";

/**
 * Simulation orchestration: runs every race of a snapshot in order, carries
 * the explicitly modeled state between races (confidence, title pressure,
 * points order), scores everything with the archive's points engine,
 * validates the results and derives consequence proposals.
 *
 * The snapshot is everything the engine reads. Stored with the run, it lets
 * a simulation be reproduced exactly with the same seed and model version.
 */

export interface SimulationSnapshot {
  type: "RACE" | "SEASON";
  year: number;
  seed: string;
  modelVersion: string;
  era: ResolvedEra;
  points: { driver: PointsRules | null; owner: PointsRules | null; systemName: string | null };
  races: { config: SimRaceConfig; cars: SimCar[] }[];
  relationships: EffectiveRelationship[];
  plannedChampionId: string | null;
  /** Person id → display name and slug (report labels only). */
  people: Record<string, { name: string; slug: string }>;
  /** The universe date the snapshot was taken under (ISO). */
  universeDate: string;
  /** Assumptions made while building the snapshot (e.g. a distance the archive does not record). */
  notes?: string[];
  /** Approved storylines open in the season that link drivers in the run (absent in older runs). */
  storylines?: SnapStoryline[];
  /** Approved safety measures adopted by the season (absent in older runs: none). */
  safety?: AdoptedMeasure[];
  /** Safety measures proposed and awaiting a decision (catalog keys): not proposed twice. */
  safetyPending?: string[];
}

export interface StandingLine {
  position: number;
  driverId: string | null;
  teamId: string | null;
  carNumber: string | null;
  name: string;
  points: number;
  wins: number;
  top5: number;
  starts: number;
  lapsLed: number;
  behind: number;
  tied: boolean;
}

export interface SimulationReport {
  modelVersion: string;
  seed: string;
  type: "RACE" | "SEASON";
  year: number;
  races: RaceSimResult[];
  driverStandings: StandingLine[];
  ownerStandings: StandingLine[];
  /** Points leader after each round. */
  leaderByRound: { round: number; raceKey: string; driverId: string | null; name: string; points: number }[];
  validation: { ok: boolean; errors: string[]; warnings: string[] };
  assumptions: string[];
  mechanisms: string[];
  storylines: string[];
  proposals: ProposalDraft[];
  pointsSystem: string | null;
}

export class SimulationCancelled extends Error {
  constructor() {
    super("Cancelled by an administrator.");
    this.name = "SimulationCancelled";
  }
}

export function checksum(v: unknown) {
  return createHash("sha256").update(stableStringify(v)).digest("hex").slice(0, 32);
}

const MECHANISMS = [
  "Confidence: a win adds 3, a top-five 1, a crash or spin-out caused by the driver costs 1.5; the shift decays by 20% after every race and stays within ±10 rating points.",
  "Title pressure: in the last third of the points races, drivers in the top three within 15% of the leader race a little more aggressively and with a little less composure.",
  "Points order: fields set by points use the simulated standings.",
];

export async function runSimulation(snap: SimulationSnapshot, hooks: { onRace?: (done: number, total: number) => Promise<void> | void } = {}): Promise<SimulationReport> {
  if (snap.modelVersion !== MODEL_VERSION) {
    throw new Error(`This snapshot was made for model ${snap.modelVersion}; the installed model is ${MODEL_VERSION}. It cannot be reproduced exactly.`);
  }
  const carry: CarryState = { confidence: {}, pressure: {}, pointsOrder: [] };
  const done: { result: RaceSimResult; lengthMiles: number | null; round: number | null }[] = [];
  const pointsRounds = snap.races.filter((r) => r.config.round != null).length;
  const rules = { driver: snap.points.driver, owner: snap.points.owner };
  const assumptions = new Set<string>(snap.notes ?? []);
  if (!snap.points.driver) assumptions.add("No points system: points and standings are not calculated.");
  // Drivers fatally injured earlier in the simulated season take no further part.
  const died = new Map<string, string>();
  for (let i = 0; i < snap.races.length; i++) {
    const { config, cars: entered } = snap.races[i]!;
    const gone = entered.filter((c) => c.personId && died.has(c.personId));
    const cars = gone.length ? entered.filter((c) => !gone.includes(c)) : entered;
    const result = simulateRace({ seed: snap.seed, modelVersion: snap.modelVersion, race: config, era: snap.era, cars, relationships: snap.relationships, carry: snap.type === "SEASON" ? carry : undefined, safetyFactor: safetyFactor(snap.safety, config.year) });
    if (gone.length) {
      result.absent = gone.map((c) => ({ key: c.key, personId: c.personId, driverName: c.driverName, reason: `Died after an accident in the ${died.get(c.personId!)} (simulated).` }));
      for (const c of gone) assumptions.add(`${c.driverName}'s entries after the ${died.get(c.personId!)} did not start: the driver died after an accident there (simulated).`);
    }
    for (const r of result.results) if (r.fatal && r.personId) died.set(r.personId, config.name);
    result.assumptions.forEach((a) => assumptions.add(a));
    done.push({ result, lengthMiles: config.lengthMiles, round: config.round });
    if (snap.type === "SEASON") {
      // Confidence.
      for (const c of result.results) {
        if (!c.personId) continue;
        let v = (carry.confidence[c.personId] ?? 0) * 0.8;
        if (c.finishPosition === 1) v += 3;
        else if (c.finishPosition != null && c.finishPosition <= 5) v += 1;
        const fault = result.events.some((e) => e.classification === "DRIVER_ERROR" && e.carKeys[0] === c.key && e.effects.retired === true);
        if (fault) v -= 1.5;
        carry.confidence[c.personId] = Math.max(-10, Math.min(10, Number(v.toFixed(3))));
      }
      // Standings so far → points order and pressure.
      if (snap.points.driver) {
        const s = scoreSimulatedRaces(done, rules, snap.year, false);
        const last = latestDriverRows(s.standings);
        carry.pointsOrder = last.map((r) => r.driverId ?? "");
        carry.pressure = {};
        const roundsRun = done.filter((d) => d.round != null).length;
        if (pointsRounds >= 3 && roundsRun >= Math.ceil((pointsRounds * 2) / 3) && last[0]) {
          for (const r of last.slice(0, 3)) if (r.driverId && r.points >= last[0].points * 0.85) carry.pressure[r.driverId] = 1;
        }
      }
    }
    await hooks.onRace?.(i + 1, snap.races.length);
  }

  // Final scoring with the archive's engine.
  const complete = snap.type === "SEASON";
  const scored = scoreSimulatedRaces(done, rules, snap.year, complete);
  const races = done.map((d) => d.result);
  const nameOf = (id: string | null, fallback = "Unresolved driver") => (id && snap.people[id]?.name) || fallback;
  const keyName = new Map(races.flatMap((r) => r.results.map((c) => [c.personId ?? `unresolved:${c.key}`, c.driverName] as const)));
  const finalRows = (champ: "DRIVER" | "OWNER") => {
    const rows = scored.standings.filter((r) => r.championship === champ);
    const maxRound = Math.max(0, ...rows.map((r) => r.round));
    return rows
      .filter((r) => r.round === maxRound)
      .sort((a, b) => a.position - b.position)
      .map<StandingLine>((r) => ({
        position: r.position,
        driverId: r.driverId?.startsWith("unresolved:") ? null : r.driverId,
        teamId: r.teamId,
        carNumber: r.carNumber,
        name: champ === "DRIVER" ? (keyName.get(r.driverId ?? "") ?? nameOf(r.driverId)) : `${r.carNumber ?? "?"}`,
        points: r.points,
        wins: r.wins,
        top5: r.top5,
        starts: r.starts,
        lapsLed: r.lapsLed,
        behind: r.behind,
        tied: r.tied,
      }));
  };
  const driverStandings = snap.points.driver ? finalRows("DRIVER") : [];
  const ownerStandings = snap.points.driver ? finalRows("OWNER") : [];
  const leaderByRound = snap.points.driver
    ? [...new Set(scored.standings.filter((r) => r.championship === "DRIVER").map((r) => r.round))]
        .sort((a, b) => a - b)
        .map((round) => {
          const lead = scored.standings.find((r) => r.championship === "DRIVER" && r.round === round && r.position === 1)!;
          return { round, raceKey: lead.raceId, driverId: lead.driverId, name: keyName.get(lead.driverId ?? "") ?? nameOf(lead.driverId), points: lead.points };
        })
    : [];

  // Validation: the engine's own race checks plus the simulator's invariants.
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const r of races) {
    for (const iss of scored.issues[r.key] ?? []) (iss.level === "error" ? errors : warnings).push(`${r.name}: ${iss.message}`);
    errors.push(...checkRace(r).map((m) => `${r.name}: ${m}`));
  }

  // Storylines: facts read from the simulation, nothing invented.
  const storylines: string[] = [];
  if (races.length > 1) {
    const winners = new Map<string, number>();
    for (const r of races) {
      const w = r.results[0];
      if (w && w.outcome !== "DID_NOT_QUALIFY") winners.set(w.driverName, (winners.get(w.driverName) ?? 0) + 1);
    }
    storylines.push(`${winners.size} different winners in ${races.length} races${winners.size ? `; most wins: ${[...winners.entries()].sort((a, b) => b[1] - a[1])[0]!.join(", ")}` : ""}.`);
    const changes = leaderByRound.filter((l, i) => i > 0 && l.driverId !== leaderByRound[i - 1]!.driverId).length;
    if (leaderByRound.length) storylines.push(`The points lead changed hands ${changes} time(s).`);
    const contacts = races.flatMap((r) => r.events).filter((e) => e.classification === "CONTACT").length;
    storylines.push(`${contacts} contact incident(s) across the season (simulated racing incidents).`);
  }
  const people: Record<string, string> = {};
  const slugs: Record<string, string> = {};
  for (const [id, p] of Object.entries(snap.people)) {
    people[id] = p.name;
    slugs[id] = p.slug;
  }
  const proposals = deriveProposals({
    year: snap.year,
    races,
    relationships: snap.relationships,
    names: people,
    slugs,
    finalDriverOrder: driverStandings.map((r) => r.driverId ?? ""),
    plannedChampionId: snap.plannedChampionId,
    complete,
    storylines: snap.storylines ?? [],
    archiveRaceIds: Object.fromEntries(snap.races.map((r) => [r.config.key, r.config.archiveRaceId])),
    safety: { adopted: snap.safety ?? [], pending: snap.safetyPending ?? [] },
  });

  return {
    modelVersion: snap.modelVersion,
    seed: snap.seed,
    type: snap.type,
    year: snap.year,
    races,
    driverStandings,
    ownerStandings,
    leaderByRound,
    validation: { ok: errors.length === 0, errors, warnings },
    assumptions: [...assumptions],
    mechanisms: snap.type === "SEASON" ? MECHANISMS : [],
    storylines,
    proposals,
    pointsSystem: snap.points.systemName,
  };
}

function latestDriverRows(rows: ReturnType<typeof scoreSimulatedRaces>["standings"]) {
  const drivers = rows.filter((r) => r.championship === "DRIVER");
  const maxRound = Math.max(0, ...drivers.map((r) => r.round));
  return drivers.filter((r) => r.round === maxRound).sort((a, b) => a.position - b.position);
}

/** The simulator's own invariants for one race. */
export function checkRace(r: RaceSimResult): string[] {
  const out: string[] = [];
  const starters = r.results.filter((c) => c.outcome !== "DID_NOT_QUALIFY");
  const finishes = starters.map((c) => c.finishPosition);
  if (new Set(finishes).size !== finishes.length) out.push("duplicate finishing positions");
  if (finishes.some((p, i) => p !== i + 1)) out.push("finishing positions are not 1…n");
  const led = starters.reduce((s, c) => s + c.lapsLed, 0);
  if (starters.length && led !== r.actualLaps) out.push(`laps led add up to ${led}, not ${r.actualLaps}`);
  if (starters.some((c) => (c.lapsCompleted ?? 0) > r.actualLaps)) out.push("a car completed more laps than the race");
  if (starters.some((c) => c.lapsCompleted != null && c.lapsLed > c.lapsCompleted)) out.push("a car led more laps than it completed");
  if (starters.length && !r.winnerKey) out.push("no winner");
  if (r.events.some((e) => /intentional/i.test(e.classification))) out.push("an event is classified as intentional (never allowed)");
  return out;
}

export type { Issue };
