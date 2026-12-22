import { z } from "zod";

/**
 * Historical-era framework. An era is a span of seasons with settings that
 * describe how racing worked then. Every setting is UNKNOWN until an
 * administrator documents it (with its basis); the engine then falls back to
 * the model's neutral default and lists that fallback among the run's
 * simulation assumptions. No precise technical specification is built in.
 */

export type EraBasis = "DOCUMENTED" | "ESTIMATED" | "ALTERNATE_HISTORY";

interface SettingDefBase {
  key: string;
  label: string;
  help: string;
  /** Read by model version sim-1 (others are documentation for later models). */
  used: boolean;
}
export type EraSettingDef =
  | (SettingDefBase & { kind: "scale"; default: number })
  | (SettingDefBase & { kind: "number"; min: number; max: number; default: number })
  | (SettingDefBase & { kind: "choice"; choices: readonly string[]; default: string })
  | (SettingDefBase & { kind: "boolean"; default: boolean })
  | (SettingDefBase & { kind: "text"; default: null });

export const QUALIFYING_FORMATS = ["TIME_TRIAL", "DRAW", "ENTRY_ORDER", "POINTS"] as const;

export const ERA_SETTINGS: readonly EraSettingDef[] = [
  { key: "qualifyingFormat", label: "How the field was set", kind: "choice", choices: QUALIFYING_FORMATS, default: "TIME_TRIAL", used: true, help: "Time trial, a draw, entry order, or points order." },
  { key: "cautionsUsed", label: "Caution periods", kind: "boolean", default: true, used: true, help: "Whether incidents brought out a caution that closed up the field." },
  { key: "cautionLaps", label: "Typical caution length (laps)", kind: "number", min: 1, max: 30, default: 4, used: true, help: "Laps run behind the pace car for an ordinary incident." },
  { key: "equipmentWeight", label: "Weight of equipment", kind: "scale", default: 50, used: true, help: "How much the car and team decide the result compared with the driver (50 = even)." },
  { key: "fieldSpread", label: "Field spread", kind: "scale", default: 50, used: true, help: "How far apart the fastest and slowest cars were." },
  { key: "fieldGaps", label: "Falling off the lead lap", kind: "number", min: 0, max: 30, default: 0, used: true, help: "How far cars dropped behind the leader: % of a lap a mid-field car lost every lap. 0 = the model's close racing; higher leaves fewer cars on the lead lap." },
  { key: "mechanicalFailureRate", label: "Mechanical failure rate", kind: "number", min: 1, max: 400, default: 50, used: true, help: "How often cars broke per mile (50 = the model's ordinary rate, 100 = twice as often, 200 = four times)." },
  { key: "tireWear", label: "Tire wear", kind: "scale", default: 50, used: true, help: "How quickly tires lost grip over a run." },
  { key: "pitStopLapFraction", label: "Pit stop time (laps lost)", kind: "number", min: 0, max: 10, default: 1, used: true, help: "Laps lost to an ordinary green-flag stop." },
  { key: "crashSeverity", label: "Accident severity", kind: "scale", default: 50, used: true, help: "How often an accident ended a car's day." },
  { key: "vehicleNotes", label: "Vehicles and equipment", kind: "text", default: null, used: false, help: "Documented vehicle characteristics." },
  { key: "surfaceNotes", label: "Track surfaces", kind: "text", default: null, used: false, help: "Prevailing surfaces." },
  { key: "distanceNotes", label: "Race distances", kind: "text", default: null, used: false, help: "Typical distances." },
  { key: "pitNotes", label: "Pit procedures", kind: "text", default: null, used: false, help: "Who could work on the car, and how." },
  { key: "tireFuelNotes", label: "Tires and fuel", kind: "text", default: null, used: false, help: "Tire and fuel characteristics." },
  { key: "safetyNotes", label: "Safety conditions", kind: "text", default: null, used: false, help: "Safety equipment and conditions." },
  { key: "rulesNotes", label: "Rules and regulations", kind: "text", default: null, used: false, help: "Relevant rules." },
  { key: "strategyNotes", label: "Available strategies", kind: "text", default: null, used: false, help: "What strategy could and could not do." },
  { key: "manufacturerNotes", label: "Manufacturer involvement", kind: "text", default: null, used: false, help: "Factory participation in the era." },
  { key: "teamNotes", label: "Team structures", kind: "text", default: null, used: false, help: "How teams were organized." },
];
export const ERA_SETTING_BY_KEY = new Map(ERA_SETTINGS.map((s) => [s.key, s]));

const settingValue = z.object({
  value: z.union([z.number(), z.string(), z.boolean()]).nullable(),
  basis: z.enum(["DOCUMENTED", "ESTIMATED", "ALTERNATE_HISTORY"]),
  note: z.string().max(2000).nullable().optional(),
});
export type EraSettingValue = z.infer<typeof settingValue>;

/** Settings JSON: only known settings are stored; a missing key is unknown. */
export const eraSettingsSchema = z.record(z.string(), settingValue).superRefine((rec, ctx) => {
  for (const [key, v] of Object.entries(rec)) {
    const def = ERA_SETTING_BY_KEY.get(key);
    if (!def) {
      ctx.addIssue({ code: "custom", path: [key], message: `Unknown era setting "${key}"` });
      continue;
    }
    if (v.value === null) continue;
    const bad = (m: string) => ctx.addIssue({ code: "custom", path: [key], message: `${def.label}: ${m}` });
    if (def.kind === "scale" && (typeof v.value !== "number" || !Number.isInteger(v.value) || v.value < 1 || v.value > 100)) bad("a whole number 1–100");
    if (def.kind === "number" && (typeof v.value !== "number" || v.value < def.min || v.value > def.max)) bad(`a number ${def.min}–${def.max}`);
    if (def.kind === "choice" && (typeof v.value !== "string" || !def.choices.includes(v.value))) bad(`one of ${def.choices.join(", ")}`);
    if (def.kind === "boolean" && typeof v.value !== "boolean") bad("yes or no");
    if (def.kind === "text" && typeof v.value !== "string") bad("text");
    if (v.basis !== "DOCUMENTED" && !v.note?.trim() && def.kind !== "text") bad("explain an estimated or alternate-history value in its note");
  }
});
export type EraSettings = z.infer<typeof eraSettingsSchema>;

export interface EraRow {
  id: string;
  name: string;
  startYear: number;
  endYear: number;
  settings: EraSettings;
}

/** The engine-ready era parameters, plus which of them are assumptions. */
export interface ResolvedEra {
  eraId: string | null;
  eraName: string | null;
  qualifyingFormat: (typeof QUALIFYING_FORMATS)[number];
  cautionsUsed: boolean;
  cautionLaps: number;
  equipmentWeight: number;
  fieldSpread: number;
  /** % of a lap a mid-field car loses each lap; absent in runs made before the setting existed. */
  fieldGaps?: number;
  mechanicalFailureRate: number;
  tireWear: number;
  pitStopLapFraction: number;
  crashSeverity: number;
  /** Settings the engine needed but the era does not establish. */
  assumed: string[];
}

export function eraForYear(eras: readonly EraRow[], year: number): EraRow | null {
  return eras.filter((e) => e.startYear <= year && e.endYear >= year).sort((a, b) => b.startYear - a.startYear)[0] ?? null;
}

export function resolveEra(era: EraRow | null): ResolvedEra {
  const assumed: string[] = [];
  const get = <T>(key: string): T => {
    const def = ERA_SETTING_BY_KEY.get(key)!;
    const v = era?.settings[key]?.value;
    if (v === undefined || v === null) {
      assumed.push(key);
      return def.default as T;
    }
    return v as T;
  };
  return {
    eraId: era?.id ?? null,
    eraName: era?.name ?? null,
    qualifyingFormat: get("qualifyingFormat"),
    cautionsUsed: get("cautionsUsed"),
    cautionLaps: get("cautionLaps"),
    equipmentWeight: get("equipmentWeight"),
    fieldSpread: get("fieldSpread"),
    fieldGaps: get("fieldGaps"),
    mechanicalFailureRate: get("mechanicalFailureRate"),
    tireWear: get("tireWear"),
    pitStopLapFraction: get("pitStopLapFraction"),
    crashSeverity: get("crashSeverity"),
    assumed,
  };
}

/** Eras may not overlap: one season has exactly one set of rules. */
export function eraOverlap(eras: readonly { id: string; name: string; startYear: number; endYear: number }[], candidate: { id?: string; startYear: number; endYear: number }) {
  return eras.find((e) => e.id !== candidate.id && e.startYear <= candidate.endYear && candidate.startYear <= e.endYear) ?? null;
}
