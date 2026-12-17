import { describe, expect, it } from "vitest";
import { parseDuration, parsePartialDate, partialDateInput } from "./partial-date";

describe("partial date input", () => {
  it("derives precision from what was typed", () => {
    expect(parsePartialDate("1937")).toEqual({ date: new Date(Date.UTC(1937, 0, 1)), precision: "YEAR" });
    expect(parsePartialDate("1937-07")).toEqual({ date: new Date(Date.UTC(1937, 6, 1)), precision: "MONTH" });
    expect(parsePartialDate("1937-07-02")).toEqual({ date: new Date(Date.UTC(1937, 6, 2)), precision: "DAY" });
    expect(parsePartialDate("")).toBeNull();
  });
  it("rejects impossible dates", () => {
    expect(typeof parsePartialDate("1937-02-30")).toBe("string");
    expect(typeof parsePartialDate("1937-13")).toBe("string");
    expect(typeof parsePartialDate("July 1937")).toBe("string");
  });
  it("round-trips", () => {
    for (const s of ["1950", "1950-06", "1950-06-18"]) {
      const r = parsePartialDate(s);
      if (!r || typeof r === "string") throw new Error("bad");
      expect(partialDateInput(r.date, r.precision)).toBe(s);
    }
  });
  it("parses durations", () => {
    expect(parseDuration("3:41:27")).toBe(13287);
    expect(parseDuration("41:27")).toBe(2487);
    expect(parseDuration("")).toBeNull();
    expect(typeof parseDuration("1:75:00")).toBe("string");
  });
});
