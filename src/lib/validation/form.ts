import { z } from "zod";

/**
 * Form field coercions. HTML forms send "" for an empty input; we turn that
 * into null ("unknown"), never 0.
 */
const blankToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);
const trimmed = (v: unknown) => (typeof v === "string" ? v.trim() : v);

export const optText = (max = 2000) =>
  z.preprocess((v) => blankToNull(trimmed(v)), z.string().max(max).nullable().default(null));

export const reqText = (max = 300) =>
  z.preprocess(trimmed, z.string({ error: "Required" }).min(1, "Required").max(max));

export const optInt = (min = 0, max = 1_000_000_000) =>
  z.preprocess(
    (v) => {
      const b = blankToNull(trimmed(v));
      return b === null || b === undefined ? null : Number(b);
    },
    z.number({ error: "Must be a whole number" }).int("Must be a whole number").min(min).max(max).nullable().default(null),
  );

export const reqInt = (min = 0, max = 1_000_000_000) =>
  z.preprocess((v) => {
    const b = blankToNull(trimmed(v));
    return b === null || b === undefined ? undefined : Number(b);
  }, z.number({ error: "Required" }).int("Must be a whole number").min(min).max(max));

export const optYear = () => optInt(1900, 2200);

/** Decimal kept as a string so no float rounding happens before Postgres. */
export const optDecimal = (scale = 3) =>
  z.preprocess(
    (v) => {
      const b = blankToNull(trimmed(v));
      return typeof b === "string" ? b.replace(/[$,]/g, "") : b;
    },
    z
      .string()
      .regex(new RegExp(`^\\d+(\\.\\d{1,${scale}})?$`), `Must be a positive number with up to ${scale} decimals`)
      .nullable()
      .default(null),
  );

export const checkbox = () => z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());

export const slugField = () =>
  z.preprocess(
    (v) => blankToNull(trimmed(v)),
    z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Lowercase letters, numbers and single hyphens only")
      .max(80)
      .nullable()
      .default(null),
  );

export const optDate = () =>
  z.preprocess(
    (v) => blankToNull(trimmed(v)),
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
      .nullable()
      .default(null),
  );

export const optId = () => z.preprocess((v) => blankToNull(trimmed(v)), z.string().nullable().default(null));

export function enumField<const T extends readonly [string, ...string[]]>(values: T) {
  return z.enum(values);
}

export function optEnum<const T extends readonly [string, ...string[]]>(values: T) {
  return z.preprocess((v) => blankToNull(v), z.enum(values).nullable().default(null));
}

/** FormData -> plain object. Keys ending in [] collect all values. */
export function formToObject(fd: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of new Set(fd.keys())) {
    if (key.startsWith("$ACTION")) continue;
    if (key.endsWith("[]")) out[key.slice(0, -2)] = fd.getAll(key).map(String);
    else out[key] = fd.get(key);
  }
  return out;
}

export interface ActionState {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string[]>;
  /** Echo of submitted values so the form can re-render them after an error. */
  values?: Record<string, string | string[]>;
  /** Changes on every submission so fields remount with echoed values. */
  submission?: number;
}

export const initialActionState: ActionState = { ok: true };

export function echoValues(fd: FormData): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(fd.keys())) {
    if (key.startsWith("$ACTION")) continue;
    const all = fd.getAll(key).filter((v): v is string => typeof v === "string");
    out[key.endsWith("[]") ? key.slice(0, -2) : key] = key.endsWith("[]") ? all : (all[0] ?? "");
  }
  return out;
}

export function zodErrorState(error: z.ZodError, fd: FormData, message = "Please correct the highlighted fields."): ActionState {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return { ok: false, message, fieldErrors, values: echoValues(fd), submission: Date.now() };
}

export function errorState(message: string, fd?: FormData, fieldErrors?: Record<string, string[]>): ActionState {
  return { ok: false, message, fieldErrors, values: fd ? echoValues(fd) : undefined, submission: Date.now() };
}

/** Domain-level validation failure with a user-facing message. */
export class DomainError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = "DomainError";
  }
}
