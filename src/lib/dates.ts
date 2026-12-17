import type { DatePrecision } from "@/generated/prisma/enums";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const MONTHS_SHORT = ["Jan.", "Feb.", "March", "April", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];

/** Dates are stored as UTC midnight (Postgres DATE). Always read them in UTC. */
export function parts(d: Date) {
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), day: d.getUTCDate() };
}

/**
 * Render a date only as precisely as it is known.
 * A date with YEAR precision is stored as Jan 1 but displays as "1931".
 */
export function formatPartialDate(
  date: Date | null | undefined,
  precision: DatePrecision = "DAY",
  style: "long" | "short" = "long",
): string | null {
  if (!date || precision === "UNKNOWN") return null;
  const { y, m, day } = parts(date);
  const names = style === "long" ? MONTHS : MONTHS_SHORT;
  if (precision === "YEAR") return String(y);
  if (precision === "MONTH") return `${names[m]} ${y}`;
  return `${names[m]} ${day}, ${y}`;
}

/** Normalize a date to the first day of its known period. */
export function truncateToPrecision(date: Date, precision: DatePrecision): Date {
  const { y, m, day } = parts(date);
  if (precision === "YEAR") return new Date(Date.UTC(y, 0, 1));
  if (precision === "MONTH") return new Date(Date.UTC(y, m, 1));
  return new Date(Date.UTC(y, m, day));
}

/**
 * Age in whole years on `asOf`. Returns null when the birth date isn't known
 * precisely enough to be sure (we never guess).
 */
export function ageOn(
  birth: Date | null | undefined,
  precision: DatePrecision,
  asOf: Date,
): number | null {
  if (!birth || precision === "UNKNOWN") return null;
  const b = parts(birth);
  const a = parts(asOf);
  if (precision === "DAY") {
    let age = a.y - b.y;
    if (a.m < b.m || (a.m === b.m && a.day < b.day)) age -= 1;
    return age;
  }
  if (precision === "MONTH") {
    if (a.m === b.m) return null; // birthday may or may not have passed
    return a.m > b.m ? a.y - b.y : a.y - b.y - 1;
  }
  return null; // YEAR precision: ambiguous by one
}

/** "YYYY-MM-DD" for <input type="date">. */
export function toDateInput(d: Date | null | undefined): string {
  if (!d) return "";
  return d.toISOString().slice(0, 10);
}

export function fromDateInput(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1));
}
