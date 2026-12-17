import { z } from "zod";
import type { DatePrecision } from "@/generated/prisma/enums";
import { parts } from "@/lib/dates";

export interface PartialDate {
  date: Date;
  precision: Exclude<DatePrecision, "UNKNOWN">;
}

/**
 * Parse "1937", "1937-07" or "1937-07-02" into a date + precision.
 * Returns null for blank input; throws a message string for invalid input.
 */
export function parsePartialDate(input: string): PartialDate | null | string {
  const s = input.trim();
  if (!s) return null;
  const m = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(s);
  if (!m) return "Use YYYY, YYYY-MM or YYYY-MM-DD";
  const y = Number(m[1]);
  if (m[2] === undefined) return { date: new Date(Date.UTC(y, 0, 1)), precision: "YEAR" };
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return "Month must be 01–12";
  if (m[3] === undefined) return { date: new Date(Date.UTC(y, mo - 1, 1)), precision: "MONTH" };
  const day = Number(m[3]);
  const date = new Date(Date.UTC(y, mo - 1, day));
  if (date.getUTCMonth() !== mo - 1 || day < 1) return "Not a real calendar date";
  return { date, precision: "DAY" };
}

/** Inverse of parsePartialDate, for prefilling inputs. */
export function partialDateInput(date: Date | null | undefined, precision: DatePrecision | null | undefined): string {
  if (!date || !precision || precision === "UNKNOWN") return "";
  const { y, m, day } = parts(date);
  const mm = String(m + 1).padStart(2, "0");
  if (precision === "YEAR") return String(y);
  if (precision === "MONTH") return `${y}-${mm}`;
  return `${y}-${mm}-${String(day).padStart(2, "0")}`;
}

export const partialDateField = () =>
  z.preprocess(
    (v) => (v === undefined || v === null ? "" : v),
    z.string().transform((v, ctx) => {
      const r = parsePartialDate(v);
      if (typeof r === "string") {
        ctx.addIssue({ code: "custom", message: r });
        return z.NEVER;
      }
      return r;
    }),
  );

/** "3:41:27" or "41:27" or "13287" (seconds) -> seconds. */
export function parseDuration(input: string): number | null | string {
  const s = input.trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s) > 0 ? Number(s) : "Must be positive";
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return "Use H:MM:SS";
  const [h, mi, se] = [Number(m[1] ?? 0), Number(m[2]), Number(m[3])];
  if (mi > 59 || se > 59) return "Minutes and seconds must be under 60";
  return h * 3600 + mi * 60 + se;
}

export const durationField = () =>
  z.preprocess(
    (v) => (v === undefined || v === null ? "" : v),
    z.string().transform((v, ctx) => {
      const r = parseDuration(v);
      if (typeof r === "string") {
        ctx.addIssue({ code: "custom", message: r });
        return z.NEVER;
      }
      return r;
    }),
  );
