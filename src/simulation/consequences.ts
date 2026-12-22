import { fromStoryline, RELATIONSHIP_LABEL, type EffectiveRelationship, type SnapStoryline } from "./relationships";
import type { RaceSimResult } from "./types";
import { nextMeasure, safetyFactor, type AdoptedMeasure } from "./safety";

/**
 * Consequence proposals derived from a simulation. Pure. These are only
 * suggestions for review: the simulator never changes canon, never invents
 * personal feelings between real people, and never labels contact as
 * intentional. An approved proposal is applied (audited) by the domain layer.
 */

export type ProposalKind = "RELATIONSHIP_CHANGE" | "NEW_RELATIONSHIP" | "CHAMPIONSHIP_IMPACT" | "STORYLINE_BEAT" | "SAFETY_MEASURE";

export interface ProposalDraft {
  kind: ProposalKind;
  title: string;
  whatHappened: string;
  rationale: string;
  influences: Record<string, unknown>;
  immediateEffects: string;
  futureEffects: string;
  affectedYears: number[];
  affectedRecords: string[];
  editorialNotes: string;
  payload: Record<string, unknown> | null;
  seasonYear: number;
  personId: string | null;
  person2Id: string | null;
  sourceEventSeq: { raceKey: string; seq: number } | null;
}

const NOT_INTENT = "The simulation records a racing incident only; it does not establish intent, a personal feud or any real person's feelings.";

type PairEvent = { race: RaceSimResult; seq: number; lap: number; type: string; description: string; context: Record<string, unknown>; effects: Record<string, unknown> };

/** The most a season's incidents can add to a pair's tension (so a new relationship starts at 51–80). */
export const MAX_TENSION_BUMP = 30;

/**
 * How much one simulated incident between two drivers adds to their tension,
 * from what happened on track only (never from intent, which the simulator
 * does not infer):
 *   - a touch where both continued: 1, or 2 if it cost real time
 *   - contact that spun a car: 3, plus up to 3 more for the time lost
 *   - a collision that put a car out: 8, or 12 if both cars were out
 *   - ×1.5 when they were racing for the lead, ×1.25 for 2nd–5th, ×1.1 for 6th–10th
 *   - +2 (+1 for a touch) in the last fifth of the race
 */
export function incidentTension(e: PairEvent): { points: number; why: string } {
  const lost = Number(e.effects.timeLostLaps ?? 0);
  const retired = Array.isArray(e.effects.retired) ? e.effects.retired.length : 0;
  let base: number;
  let what: string;
  if (e.type === "COLLISION") {
    base = retired >= 2 ? 12 : 8;
    what = retired >= 2 ? "both cars out" : "one car out";
  } else if (e.type === "CONTACT_SPIN") {
    base = 3 + Math.min(3, Math.round(lost * 3));
    what = `a car spun (${lost.toFixed(1)} laps lost)`;
  } else {
    base = lost >= 0.08 ? 2 : 1;
    what = "touched, both continued";
  }
  const pos = typeof e.context.position === "number" ? e.context.position : null;
  const factor = pos === 1 ? 1.5 : pos != null && pos <= 5 ? 1.25 : pos != null && pos <= 10 ? 1.1 : 1;
  const laps = e.race.actualLaps || e.race.scheduledLaps;
  const late = laps > 0 && e.lap > 0.8 * laps;
  const points = Math.max(1, Math.round(base * factor + (late ? (e.type === "CONTACT" ? 1 : 2) : 0)));
  const where = pos === 1 ? "racing for the lead" : pos != null ? `racing for ${ordinal(pos)}` : null;
  return { points, why: `+${points}: ${e.race.name}, lap ${e.lap}: ${[what, where, late ? "late in the race" : null].filter(Boolean).join(", ")}` };
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

/** Contact between two identified drivers, by pair ("a|b", ids sorted), in race order. */
export function contactPairs(races: RaceSimResult[]) {
  const pairs = new Map<string, { a: string; b: string; events: PairEvent[] }>();
  for (const race of races) {
    for (const ev of race.events) {
      if (ev.classification !== "CONTACT" && ev.classification !== "RACING_INCIDENT") continue;
      if (ev.personIds.length !== 2) continue;
      const [a, b] = [...ev.personIds].sort() as [string, string];
      const k = `${a}|${b}`;
      const p = pairs.get(k) ?? { a, b, events: [] as PairEvent[] };
      p.events.push({ race, seq: ev.seq, lap: ev.lap, type: ev.type, description: ev.description, context: ev.context ?? {}, effects: ev.effects ?? {} });
      pairs.set(k, p);
    }
  }
  return pairs;
}

/** What a pair's incidents in one simulation add to their tension, with the reasons. */
export function pairTension(events: PairEvent[]) {
  const scored = events.map(incidentTension);
  const total = scored.reduce((t, x) => t + x.points, 0);
  const delta = Math.min(MAX_TENSION_BUMP, total);
  const breakdown = `Tension +${delta}${total > MAX_TENSION_BUMP ? ` (capped at ${MAX_TENSION_BUMP})` : ""}, from what happened:\n${scored.map((x) => x.why).join("\n")}`;
  return { scored, delta, breakdown };
}

export function deriveProposals(args: {
  year: number;
  races: RaceSimResult[];
  relationships: EffectiveRelationship[];
  names: Record<string, string>;
  slugs: Record<string, string>;
  finalDriverOrder: string[];
  plannedChampionId: string | null;
  complete: boolean;
  /** Approved storylines open in the season that link drivers in the run. */
  storylines?: SnapStoryline[];
  /** Race key → archive race (null for a custom race). */
  archiveRaceIds?: Record<string, string | null>;
  /** Safety measures adopted, and those already proposed and awaiting a decision (catalog keys). */
  safety?: { adopted: AdoptedMeasure[]; pending: string[] };
}): ProposalDraft[] {
  const { year, races, names, slugs } = args;
  const out: ProposalDraft[] = [];
  const name = (id: string) => names[id] ?? id;
  const ref = (id: string) => (slugs[id] ? `driver:${slugs[id]}` : id);
  const relBetween = (a: string, b: string) => args.relationships.find((r) => (r.fromId === a && r.toId === b) || (r.fromId === b && r.toId === a));

  // ── Contact between two identified drivers → tension may change.
  const pairs = contactPairs(races);
  for (const p of pairs.values()) {
    const serious = p.events.filter((e) => e.type !== "CONTACT");
    if (!serious.length && p.events.length < 2) continue; // a single light touch is not a development
    const rel = relBetween(p.a, p.b);
    const list = p.events.map((e) => `${e.race.name}, lap ${e.lap}: ${e.description}`).join("\n");
    const first = p.events[0]!;
    const { scored, delta, breakdown } = pairTension(p.events);
    if (rel && fromStoryline(rel)) {
      const story = args.storylines?.find((s) => s.id === rel.storylineId);
      out.push({
        kind: "NEW_RELATIONSHIP",
        title: `${name(p.a)} – ${name(p.b)}: record the storyline rivalry, tension raised (+${delta})`,
        whatHappened: list,
        rationale: `${p.events.length} simulated incident(s) between two drivers of the approved rivalry storyline "${story?.title ?? "—"}", which has no relationship record for them. Approving this creates that record, linked to the storyline, so later simulations use the raised tension. ${NOT_INTENT}`,
        influences: { storyline: { id: rel.storylineId, title: story?.title ?? null }, incidents: p.events.length, serious: serious.length },
        immediateEffects: `Creates an approved, active rivalry from ${year}, linked to the storyline, with tension ${50 + delta}.\n\n${breakdown.replace(`Tension +${delta}`, `Starting tension 50 + ${delta}`)}`,
        futureEffects: "Higher tension makes close battles between these drivers somewhat more likely to produce contact in later simulations (never certain).",
        affectedYears: [year],
        affectedRecords: [ref(p.a), ref(p.b)],
        editorialNotes: "Any article describing the incident must present it as a racing incident unless intent is documented.",
        payload: { type: "RIVALRY", driverAId: p.a, driverBId: p.b, mutual: true, intensity: null, tension: 50 + delta, respect: null, startYear: year, storylineId: rel.storylineId ?? null },
        seasonYear: year,
        personId: p.a,
        person2Id: p.b,
        sourceEventSeq: { raceKey: first.race.key, seq: first.seq },
      });
    } else if (rel) {
      out.push({
        kind: "RELATIONSHIP_CHANGE",
        title: `${name(p.a)} – ${name(p.b)}: tension may rise (+${delta})`,
        whatHappened: list,
        rationale: `${p.events.length} simulated incident(s) between two drivers who already have an approved ${RELATIONSHIP_LABEL[rel.type].toLowerCase()}. ${NOT_INTENT}`,
        influences: { relationship: { id: rel.id, type: rel.type, tension: rel.tension, respect: rel.respect }, incidents: p.events.length, serious: serious.length, tension: scored },
        immediateEffects: `Adds a relationship event in ${year} with tension +${delta}.\n\n${breakdown}`,
        futureEffects: "Higher tension makes close battles between these drivers somewhat more likely to produce contact in later simulations (never certain).",
        affectedYears: [year],
        affectedRecords: [ref(p.a), ref(p.b)],
        editorialNotes: "Any article describing the incident must present it as a racing incident unless intent is documented.",
        payload: { relationshipId: rel.id, tensionDelta: delta, respectDelta: 0, year, eventTitle: `Simulated incident(s), ${year}` },
        seasonYear: year,
        personId: p.a,
        person2Id: p.b,
        sourceEventSeq: { raceKey: first.race.key, seq: first.seq },
      });
    } else {
      out.push({
        kind: "NEW_RELATIONSHIP",
        title: `${name(p.a)} – ${name(p.b)}: competitive tension (alternate history)`,
        whatHappened: list,
        rationale: `${p.events.length} simulated incident(s) between drivers with no recorded relationship. Approving this creates an alternate-history competitive tension; it is not supported by research. ${NOT_INTENT}`,
        influences: { incidents: p.events.length, serious: serious.length, tension: scored },
        immediateEffects: `Creates an approved, active "competitive tension" relationship from ${year}, basis alternate history, starting at tension ${50 + delta}.\n\n${breakdown.replace(`Tension +${delta}`, `Starting tension 50 + ${delta}`)}`,
        futureEffects: "The relationship would influence later simulations until it is resolved or made dormant.",
        affectedYears: [year],
        affectedRecords: [ref(p.a), ref(p.b)],
        editorialNotes: "Biographies' rivalry sections may need review once later seasons reflect it.",
        payload: { type: "COMPETITIVE_TENSION", driverAId: p.a, driverBId: p.b, mutual: true, intensity: Math.min(100, 35 + delta), tension: 50 + delta, respect: null, startYear: year },
        seasonYear: year,
        personId: p.a,
        person2Id: p.b,
        sourceEventSeq: { raceKey: first.race.key, seq: first.seq },
      });
    }
  }

  // ── Repeated battles for wins (1st and 2nd together, both leading laps).
  const duels = new Map<string, { a: string; b: string; races: string[] }>();
  for (const race of races) {
    const [w, s] = race.results;
    if (!w?.personId || !s?.personId || w.outcome !== "FINISHED" || s.outcome !== "FINISHED" || w.lapsLed === 0 || s.lapsLed === 0) continue;
    const [a, b] = [w.personId, s.personId].sort() as [string, string];
    const d = duels.get(`${a}|${b}`) ?? { a, b, races: [] as string[] };
    d.races.push(race.name);
    duels.set(`${a}|${b}`, d);
  }
  for (const d of duels.values()) {
    if (d.races.length < 3 || relBetween(d.a, d.b) || pairs.has(`${d.a}|${d.b}`)) continue;
    out.push({
      kind: "NEW_RELATIONSHIP",
      title: `${name(d.a)} – ${name(d.b)}: on-track rivalry (alternate history)`,
      whatHappened: `Finished first and second, both leading laps, in ${d.races.length} simulated races: ${d.races.join("; ")}.`,
      rationale: "Repeated battles for victory in the simulation. A competitive rivalry on the track only — nothing about the drivers' personal relationship is implied.",
      influences: { races: d.races },
      immediateEffects: `Creates an approved, active "respectful rivalry" from ${year}, basis alternate history.`,
      futureEffects: "Slightly harder racing between the two in later simulations, tempered by respect.",
      affectedYears: [year],
      affectedRecords: [ref(d.a), ref(d.b)],
      editorialNotes: "Season summary and biographies may mention the rivalry once approved.",
      payload: { type: "RESPECTFUL_RIVALRY", driverAId: d.a, driverBId: d.b, mutual: true, intensity: 55, tension: 40, respect: 65, startYear: year },
      seasonYear: year,
      personId: d.a,
      person2Id: d.b,
      sourceEventSeq: null,
    });
  }

  // ── What the run adds to each approved storyline its drivers are in.
  for (const s of args.storylines ?? []) out.push(...storylineBeat(args, s, pairs));

  // ── Championship differs from approved canon.
  if (args.complete && args.plannedChampionId && args.finalDriverOrder[0] && args.finalDriverOrder[0] !== args.plannedChampionId) {
    const sim = args.finalDriverOrder[0];
    out.push({
      kind: "CHAMPIONSHIP_IMPACT",
      title: `${year} title: simulation crowns ${name(sim)}, approved canon has ${name(args.plannedChampionId)}`,
      whatHappened: `The simulated season ends with ${name(sim)} first in the drivers' standings; the approved season plan names ${name(args.plannedChampionId)} champion.`,
      rationale: "The simulated championship conflicts with an approved season plan.",
      influences: { simulatedOrder: args.finalDriverOrder.slice(0, 5) },
      immediateEffects: "None automatically. Approval records a proposed alternate-history decision for the canon workflow; the approved plan is not changed.",
      futureEffects: "If later adopted, every later season inherits a different champion: careers, team decisions and the record book change.",
      affectedYears: [year],
      affectedRecords: [ref(sim), ref(args.plannedChampionId), `season:${year}`],
      editorialNotes: "Season summary, champion biographies and championship features would need review.",
      payload: null,
      seasonYear: year,
      personId: sim,
      person2Id: args.plannedChampionId,
      sourceEventSeq: null,
    });
  }

  // ── A fatal accident → the sport may answer it with a safety measure.
  // The next measure the technology of the time allows; adopted only if approved.
  const taken = [...(args.safety?.adopted ?? []).map((m) => m.key), ...(args.safety?.pending ?? [])];
  for (const race of races) {
    for (const ev of race.events.filter((e) => e.type === "FATALITY")) {
      const car = race.results.find((c) => c.key === ev.carKeys[0]);
      const who = car?.driverName ?? "a driver";
      const m = nextMeasure(taken, year + 1);
      if (!m) continue;
      taken.push(m.key);
      const now = safetyFactor(args.safety?.adopted, year + 1);
      out.push({
        kind: "SAFETY_MEASURE",
        title: `${m.name} from ${year + 1} (after the death of ${who})`,
        whatHappened: `${who} was fatally injured in a crash on lap ${ev.lap} of ${race.name} (simulated).`,
        rationale: `In this universe the sport's safety rules change in answer to its own accidents. This is the next measure the technology of ${year + 1} allows that has not been adopted: ${m.description}`,
        influences: { race: race.name, lap: ev.lap, driver: who, chanceOfTheFatalCrash: ev.context.chance ?? null, measure: m.key, adoptedBefore: (args.safety?.adopted ?? []).map((a) => `${a.name} (${a.year})`) },
        immediateEffects: `None to any record. From ${year + 1} on, simulated crashes are ${Math.round((1 - m.factor) * 100)}% less likely to be fatal (all measures in force together: ${Math.round((1 - now * m.factor) * 100)}% less than with none).`,
        futureEffects: "Every later season is simulated with the measure in force. A rule change article is published when it is approved.",
        affectedYears: [year + 1],
        affectedRecords: car?.personId ? [ref(car.personId)] : [],
        editorialNotes: "A rule change article is written on approval.",
        payload: { key: m.key, name: m.name, description: m.description, year: year + 1, factor: m.factor, personId: car?.personId ?? null, raceId: args.archiveRaceIds?.[race.key] ?? null, reason: `After the death of ${who} in ${race.name}, ${year}.` },
        seasonYear: year + 1,
        personId: car?.personId ?? null,
        person2Id: null,
        sourceEventSeq: { raceKey: race.key, seq: ev.seq },
      });
    }
  }
  return out;
}

const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

/**
 * One proposed beat for a storyline: the facts of the run for the storyline's
 * drivers (results, contact between them, who finished ahead). Nothing about
 * feelings or motives. Proposed only when a linked driver started.
 */
function storylineBeat(
  args: Parameters<typeof deriveProposals>[0],
  s: SnapStoryline,
  pairs: Map<string, { a: string; b: string; events: { race: RaceSimResult; seq: number; lap: number; type: string; description: string }[] }>,
): ProposalDraft[] {
  const { year, races, names } = args;
  const name = (id: string) => names[id] ?? id;
  const started = (r: RaceSimResult, id: string) => r.results.find((c) => c.personId === id && c.startPosition != null);
  const drivers = s.personIds.filter((id) => races.some((r) => started(r, id)));
  if (!drivers.length) return [];
  const season = races.length > 1;
  const race = races[0]!;
  const lines: string[] = [];
  for (const id of drivers) {
    if (season) {
      const res = races.map((r) => started(r, id)).filter((c): c is NonNullable<typeof c> => !!c);
      const wins = res.filter((c) => c.finishPosition === 1).length;
      const top5 = res.filter((c) => c.finishPosition != null && c.finishPosition <= 5).length;
      const pos = args.finalDriverOrder.indexOf(id);
      lines.push(`${name(id)}: ${res.length} start${res.length === 1 ? "" : "s"}, ${wins} win${wins === 1 ? "" : "s"}, ${top5} top-five finish${top5 === 1 ? "" : "es"}${pos >= 0 && args.complete ? `, ${ord(pos + 1)} in the final standings` : ""}.`);
    } else {
      const c = started(race, id);
      if (c) lines.push(`${name(id)}: started ${ord(c.startPosition!)}, ${c.outcome === "FINISHED" ? `finished ${ord(c.finishPosition!)}` : `finished ${ord(c.finishPosition!)} (${c.status.toLowerCase()})`}${c.lapsLed ? `, led ${c.lapsLed} lap${c.lapsLed === 1 ? "" : "s"}` : ""}.`);
    }
  }
  const contact: string[] = [];
  const ahead: string[] = [];
  for (let i = 0; i < drivers.length; i++) {
    for (let j = i + 1; j < drivers.length; j++) {
      const [a, b] = [drivers[i]!, drivers[j]!].sort() as [string, string];
      for (const e of pairs.get(`${a}|${b}`)?.events ?? []) contact.push(`${e.race.name}, lap ${e.lap}: ${e.description}`);
      if (s.kind === "RIVALRY") {
        let aw = 0;
        let bw = 0;
        for (const r of races) {
          const ca = started(r, a);
          const cb = started(r, b);
          if (!ca || !cb || ca.finishPosition == null || cb.finishPosition == null) continue;
          if (ca.finishPosition < cb.finishPosition) aw++;
          else bw++;
        }
        if (aw + bw) ahead.push(`${name(a)} finished ahead of ${name(b)} ${aw} time${aw === 1 ? "" : "s"}, ${name(b)} ahead ${bw} time${bw === 1 ? "" : "s"}.`);
      }
    }
  }
  // A race run with nothing between the storyline's drivers and none in the top five is not a development.
  if (!season && !contact.length && !drivers.some((id) => (started(race, id)?.finishPosition ?? 99) <= 5)) return [];
  const what = [...lines, ...ahead, ...(contact.length ? ["Contact between them (simulated racing incidents):", ...contact] : [])].join("\n");
  const title = season ? `${s.title}: the ${year} season (simulated)` : `${s.title}: ${race.name}, ${year} (simulated)`;
  return [
    {
      kind: "STORYLINE_BEAT",
      title: title.slice(0, 300),
      whatHappened: what,
      rationale: `The simulation's results for the drivers of the approved storyline "${s.title}". A beat records what happened; it does not decide what happens next.${contact.length ? ` ${NOT_INTENT}` : ""}`,
      influences: { storyline: { id: s.id, title: s.title, kind: s.kind } },
      immediateEffects: `Adds a ${year} beat to the storyline${season ? "" : ", linked to the race"}.`,
      futureEffects: "None automatically. Season plans and later simulations read the storyline as it stands.",
      affectedYears: [year],
      affectedRecords: drivers.map((id) => (args.slugs[id] ? `driver:${args.slugs[id]}` : id)),
      editorialNotes: "The beat links to the race recap or season recap when the newsroom has written one.",
      payload: { storylineId: s.id, year, title: title.slice(0, 300), description: what.slice(0, 4000), raceId: season ? null : (args.archiveRaceIds?.[race.key] ?? null) },
      seasonYear: year,
      personId: drivers[0] ?? null,
      person2Id: drivers[1] ?? null,
      sourceEventSeq: null,
    },
  ];
}
