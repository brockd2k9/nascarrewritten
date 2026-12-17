/**
 * Display helpers. The cardinal rule: null means UNKNOWN and is never shown as 0.
 * Components render `UNKNOWN_MARK` (an em dash with an "Unknown" tooltip) instead.
 */

export const UNKNOWN_MARK = "—";

type Num = number | string | { toString(): string } | null | undefined;

function toNumber(v: Num): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v.toString());
  return Number.isFinite(n) ? n : null;
}

export function fmtInt(v: Num): string | null {
  const n = toNumber(v);
  return n === null ? null : Math.round(n).toLocaleString("en-US");
}

export function fmtDecimal(v: Num, digits = 3): string | null {
  const n = toNumber(v);
  return n === null ? null : n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtMoney(v: Num): string | null {
  const n = toNumber(v);
  if (n === null) return null;
  const whole = Number.isInteger(n);
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

export function fmtMiles(v: Num): string | null {
  const n = toNumber(v);
  if (n === null) return null;
  return `${n.toLocaleString("en-US", { maximumFractionDigits: 3 })} mi.`;
}

export function fmtDuration(seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined) return null;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]!);
}

export interface NameParts {
  firstName: string;
  middleName?: string | null;
  lastName: string;
  suffix?: string | null;
  nickname?: string | null;
}

/** Name as printed in results: "Lee Petty", "Buck Baker", "Bobby Allison Jr." */
export function displayName(p: NameParts): string {
  return [p.firstName, p.lastName].join(" ") + (p.suffix ? ` ${p.suffix}` : "");
}

/** Full formal name: "Lee Arnold Petty". */
export function fullName(p: NameParts): string {
  return [p.firstName, p.middleName, p.lastName, p.suffix].filter(Boolean).join(" ");
}

/** "Petty, Lee" for sorted lists. */
export function sortName(p: NameParts): string {
  return `${p.lastName}, ${p.firstName}${p.suffix ? ` ${p.suffix}` : ""}`;
}

export function yearRange(start: number | null | undefined, end: number | null | undefined): string | null {
  if (start == null && end == null) return null;
  if (start != null && end == null) return `${start}–`;
  if (start == null) return `–${end}`;
  return start === end ? String(start) : `${start}–${end}`;
}

/** Turn SCREAMING_ENUM values into "Screaming enum". */
export function humanize(value: string): string {
  const s = value.toLowerCase().replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
