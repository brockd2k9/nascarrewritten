import { RELATIONSHIP_LABEL, type EffectiveRelationship } from "./relationships";
import type { RaceSimResult } from "./types";

/**
 * Consequence proposals derived from a simulation. Pure. These are only
 * suggestions for review: the simulator never changes canon, never invents
 * personal feelings between real people, and never labels contact as
 * intentional. An approved proposal is applied (audited) by the domain layer.
 */

export type ProposalKind = "RELATIONSHIP_CHANGE" | "NEW_RELATIONSHIP" | "CHAMPIONSHIP_IMPACT";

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

export function deriveProposals(args: {
  year: number;
  races: RaceSimResult[];
  relationships: EffectiveRelationship[];
  names: Record<string, string>;
  slugs: Record<string, string>;
  finalDriverOrder: string[];
  plannedChampionId: string | null;
  complete: boolean;
}): ProposalDraft[] {
  const { year, races, names, slugs } = args;
  const out: ProposalDraft[] = [];
  const name = (id: string) => names[id] ?? id;
  const ref = (id: string) => (slugs[id] ? `driver:${slugs[id]}` : id);
  const relBetween = (a: string, b: string) => args.relationships.find((r) => (r.fromId === a && r.toId === b) || (r.fromId === b && r.toId === a));

  // ── Contact between two identified drivers → tension may change.
  const pairs = new Map<string, { a: string; b: string; events: { race: RaceSimResult; seq: number; lap: number; type: string; description: string }[] }>();
  for (const race of races) {
    for (const ev of race.events) {
      if (ev.classification !== "CONTACT" && ev.classification !== "RACING_INCIDENT") continue;
      if (ev.personIds.length !== 2) continue;
      const [a, b] = [...ev.personIds].sort() as [string, string];
      const k = `${a}|${b}`;
      const p = pairs.get(k) ?? { a, b, events: [] as { race: RaceSimResult; seq: number; lap: number; type: string; description: string }[] };
      p.events.push({ race, seq: ev.seq, lap: ev.lap, type: ev.type, description: ev.description });
      pairs.set(k, p);
    }
  }
  for (const p of pairs.values()) {
    const serious = p.events.filter((e) => e.type !== "CONTACT");
    if (!serious.length && p.events.length < 2) continue; // a single light touch is not a development
    const rel = relBetween(p.a, p.b);
    const list = p.events.map((e) => `${e.race.name}, lap ${e.lap}: ${e.description}`).join("\n");
    const first = p.events[0]!;
    const delta = Math.min(15, 4 * serious.length + 2 * (p.events.length - serious.length));
    if (rel) {
      out.push({
        kind: "RELATIONSHIP_CHANGE",
        title: `${name(p.a)} – ${name(p.b)}: tension may rise (+${delta})`,
        whatHappened: list,
        rationale: `${p.events.length} simulated incident(s) between two drivers who already have an approved ${RELATIONSHIP_LABEL[rel.type].toLowerCase()}. ${NOT_INTENT}`,
        influences: { relationship: { id: rel.id, type: rel.type, tension: rel.tension, respect: rel.respect }, incidents: p.events.length, serious: serious.length },
        immediateEffects: `Adds a relationship event in ${year} with tension +${delta}.`,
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
        influences: { incidents: p.events.length, serious: serious.length },
        immediateEffects: `Creates an approved, active "competitive tension" relationship from ${year}, basis alternate history.`,
        futureEffects: "The relationship would influence later simulations until it is resolved or made dormant.",
        affectedYears: [year],
        affectedRecords: [ref(p.a), ref(p.b)],
        editorialNotes: "Biographies' rivalry sections may need review once later seasons reflect it.",
        payload: { type: "COMPETITIVE_TENSION", driverAId: p.a, driverBId: p.b, mutual: true, intensity: 35 + delta, tension: 50 + delta, respect: null, startYear: year },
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
  return out;
}
