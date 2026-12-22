/**
 * Safety in this universe evolves through its own history (the owner's
 * request, 2026-12-22): a fatal accident leads to a proposed safety measure,
 * and only a measure the owner approves makes later races safer. The measures
 * are the kinds the sport really adopted, in roughly the order the
 * technology allowed; when each is adopted here is decided by this universe.
 * Pure.
 */

export interface SafetyMeasureDef {
  key: string;
  name: string;
  /** What the rule requires (public wording, for the news). */
  description: string;
  /** The first season the technology makes it possible. */
  earliest: number;
  /** Multiplies the chance that a crash is fatal (lower is safer). */
  factor: number;
}

export const SAFETY_MEASURES: SafetyMeasureDef[] = [
  { key: "roll-bars", name: "Roll bars required", description: "Every car must carry a steel roll bar over the driver's seat.", earliest: 1950, factor: 0.78 },
  { key: "seat-belts", name: "Seat belts required", description: "Drivers must be held in by an aircraft-type lap belt, firmly anchored to the frame.", earliest: 1950, factor: 0.8 },
  { key: "helmets", name: "Hard-shell helmets required", description: "Drivers must wear an approved hard-shell crash helmet.", earliest: 1951, factor: 0.85 },
  { key: "guardrails", name: "Steel guardrails at speedways", description: "Speedways must replace wooden fencing with steel guardrails on the outside of the turns.", earliest: 1953, factor: 0.86 },
  { key: "shoulder-harness", name: "Shoulder harness required", description: "Drivers must wear a shoulder harness as well as the lap belt.", earliest: 1956, factor: 0.85 },
  { key: "roll-cage", name: "Full roll cages required", description: "The roll bar gives way to a full tubular steel cage around the driver.", earliest: 1959, factor: 0.8 },
  { key: "fire-suits", name: "Fire-resistant driving suits required", description: "Drivers must wear driving suits treated to resist fire.", earliest: 1962, factor: 0.85 },
  { key: "fuel-cells", name: "Fuel cells required", description: "Fuel must be carried in a rubber bladder inside a steel container, to keep it from spilling and burning in a crash.", earliest: 1965, factor: 0.75 },
  { key: "window-nets", name: "Window nets required", description: "A net must cover the driver's window, to keep the driver's head and arms inside the car.", earliest: 1970, factor: 0.9 },
  { key: "fire-systems", name: "On-board fire extinguishers required", description: "Every car must carry a fire-extinguishing system the driver can set off.", earliest: 1972, factor: 0.9 },
  { key: "full-face-helmets", name: "Full-face helmets required", description: "Drivers must wear full-face helmets.", earliest: 1978, factor: 0.9 },
  { key: "roof-flaps", name: "Roof flaps required", description: "Flaps on the roof open when a car turns backwards at speed, to keep it on the ground.", earliest: 1993, factor: 0.9 },
  { key: "head-and-neck", name: "Head-and-neck restraints required", description: "Drivers must wear a device that keeps the head from whipping forward in a frontal impact.", earliest: 2000, factor: 0.55 },
  { key: "energy-barriers", name: "Energy-absorbing barriers", description: "Walls at the speedways get an energy-absorbing layer of steel and foam.", earliest: 2002, factor: 0.7 },
];

export interface AdoptedMeasure {
  key: string;
  name: string;
  /** In force from this season on. */
  year: number;
  factor: number;
}

/** Product of the measures in force in a season (1 = none). */
export function safetyFactor(adopted: AdoptedMeasure[] | undefined, year: number): number {
  return (adopted ?? []).filter((m) => m.year <= year).reduce((f, m) => f * m.factor, 1);
}

/** The next measure the technology allows by `year`, not yet adopted or proposed. */
export function nextMeasure(taken: Iterable<string>, year: number): SafetyMeasureDef | null {
  const t = new Set(taken);
  return SAFETY_MEASURES.find((m) => !t.has(m.key) && m.earliest <= year) ?? null;
}

export const measureByKey = (key: string) => SAFETY_MEASURES.find((m) => m.key === key) ?? null;
