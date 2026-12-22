/**
 * Driver relationships as the simulator sees them. Pure functions: the
 * domain layer loads rows, these decide what is in force for a season.
 *
 * Only an APPROVED relationship whose status is ACTIVE and whose span covers
 * the season influences a race. Proposed, rejected, dormant and resolved
 * relationships have no effect. Tension and respect start from the
 * relationship's values and move by the deltas of its events up to and
 * including the season.
 */

export type RelationshipType =
  | "RIVALRY"
  | "RESPECTFUL_RIVALRY"
  | "PERSONAL_FEUD"
  | "TEAMMATES"
  | "FORMER_TEAMMATES"
  | "FRIENDS"
  | "MENTORSHIP"
  | "PROFESSIONAL_RESPECT"
  | "COMPETITIVE_TENSION"
  | "OTHER";

export const RELATIONSHIP_LABEL: Record<RelationshipType, string> = {
  RIVALRY: "Rivalry",
  RESPECTFUL_RIVALRY: "Respectful rivalry",
  PERSONAL_FEUD: "Personal feud",
  TEAMMATES: "Teammates",
  FORMER_TEAMMATES: "Former teammates",
  FRIENDS: "Friends",
  MENTORSHIP: "Mentorship",
  PROFESSIONAL_RESPECT: "Professional respect",
  COMPETITIVE_TENSION: "Competitive tension",
  OTHER: "Other",
};

export interface RelationshipRow {
  id: string;
  driverAId: string;
  driverBId: string;
  type: RelationshipType;
  mutual: boolean;
  intensity: number | null;
  respect: number | null;
  tension: number | null;
  startYear: number;
  endYear: number | null;
  status: "PROPOSED" | "ACTIVE" | "DORMANT" | "RESOLVED" | "REJECTED";
  decision: "PROPOSED" | "APPROVED" | "REJECTED";
  /** The storyline this relationship belongs to, if any. */
  storylineId?: string | null;
  events: { year: number; tensionDelta: number; respectDelta: number }[];
}

export interface EffectiveRelationship {
  id: string;
  /** The driver whose attitude this describes. */
  fromId: string;
  toId: string;
  type: RelationshipType;
  intensity: number | null;
  tension: number | null;
  respect: number | null;
  /**
   * The storyline it belongs to. A relationship read from a storyline alone
   * (no relationship record) has the id "storyline:<id>".
   */
  storylineId?: string | null;
}

/** An approved storyline the simulator can see, with the drivers it links. */
export interface SnapStoryline {
  id: string;
  title: string;
  kind: "RIVALRY" | "STORYLINE" | "DEVELOPMENT";
  startYear: number;
  endYear: number | null;
  personIds: string[];
}

export const fromStoryline = (r: Pick<EffectiveRelationship, "id">) => r.id.startsWith("storyline:");

/**
 * Approved rivalry storylines in force for the season, for pairs of their
 * drivers with no relationship record in force: simulated as a rivalry whose
 * intensity, tension and respect are unknown (the model's middle values).
 */
export function storylineRivalries(storylines: readonly SnapStoryline[], existing: readonly EffectiveRelationship[], year: number): EffectiveRelationship[] {
  const out: EffectiveRelationship[] = [];
  const has = (a: string, b: string) => [...existing, ...out].some((r) => r.fromId === a && r.toId === b);
  for (const s of storylines) {
    if (s.kind !== "RIVALRY" || s.startYear > year || (s.endYear != null && s.endYear < year)) continue;
    for (let i = 0; i < s.personIds.length; i++) {
      for (let j = i + 1; j < s.personIds.length; j++) {
        const [a, b] = [s.personIds[i]!, s.personIds[j]!];
        if (has(a, b) || has(b, a)) continue;
        const base = { id: `storyline:${s.id}`, type: "RIVALRY" as const, intensity: null, tension: null, respect: null, storylineId: s.id };
        out.push({ ...base, fromId: a, toId: b }, { ...base, fromId: b, toId: a });
      }
    }
  }
  return out;
}

const clamp = (v: number) => Math.max(1, Math.min(100, Math.round(v)));

export function isInForce(r: RelationshipRow, year: number) {
  return r.decision === "APPROVED" && r.status === "ACTIVE" && r.startYear <= year && (r.endYear == null || r.endYear >= year);
}

/**
 * Directed relationships in force for the season. A mutual relationship
 * applies both ways; a one-sided one only from A toward B.
 */
export function effectiveRelationships(rows: readonly RelationshipRow[], year: number): EffectiveRelationship[] {
  const out: EffectiveRelationship[] = [];
  for (const r of rows) {
    if (!isInForce(r, year)) continue;
    const ev = r.events.filter((e) => e.year <= year);
    const tension = r.tension == null && ev.every((e) => e.tensionDelta === 0) ? null : clamp((r.tension ?? 50) + ev.reduce((s, e) => s + e.tensionDelta, 0));
    const respect = r.respect == null && ev.every((e) => e.respectDelta === 0) ? null : clamp((r.respect ?? 50) + ev.reduce((s, e) => s + e.respectDelta, 0));
    const base = { id: r.id, type: r.type, intensity: r.intensity, tension, respect, storylineId: r.storylineId ?? null };
    out.push({ ...base, fromId: r.driverAId, toId: r.driverBId });
    if (r.mutual) out.push({ ...base, fromId: r.driverBId, toId: r.driverAId });
  }
  return out;
}

/**
 * How a relationship changes one driver's behavior toward another when
 * racing for position: a multiplier on how hard they press (aggression) and
 * on the chance a close battle produces contact. Bounded: a relationship
 * makes contact somewhat more (or less) likely; it never forces it.
 */
export function relationshipFactor(rel: EffectiveRelationship | undefined): { aggression: number; contact: number } {
  if (!rel) return { aggression: 1, contact: 1 };
  const tension = (rel.tension ?? 50) / 100;
  const respect = (rel.respect ?? 50) / 100;
  const intensity = (rel.intensity ?? 50) / 100;
  let aggression = 1;
  let contact = 1;
  switch (rel.type) {
    case "RIVALRY":
    case "COMPETITIVE_TENSION":
      aggression = 1 + 0.25 * intensity;
      contact = 1 + 0.6 * tension - 0.3 * respect;
      break;
    case "PERSONAL_FEUD":
      aggression = 1 + 0.35 * intensity;
      contact = 1 + 0.9 * tension - 0.3 * respect;
      break;
    case "RESPECTFUL_RIVALRY":
      aggression = 1 + 0.2 * intensity;
      contact = 1 + 0.2 * tension - 0.5 * respect;
      break;
    case "FRIENDS":
    case "MENTORSHIP":
    case "PROFESSIONAL_RESPECT":
    case "TEAMMATES":
    case "FORMER_TEAMMATES":
      aggression = 1 - 0.1 * intensity;
      contact = 1 - 0.4 * respect;
      break;
    default:
      break;
  }
  return { aggression: Math.max(0.7, Math.min(1.4, aggression)), contact: Math.max(0.4, Math.min(2, contact)) };
}
