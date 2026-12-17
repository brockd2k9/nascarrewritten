import { describe, expect, it } from "vitest";
import { ageOn, formatPartialDate, truncateToPrecision } from "./dates";

const d = (y: number, m: number, day: number) => new Date(Date.UTC(y, m - 1, day));

describe("partial dates", () => {
  it("formats only the known part", () => {
    expect(formatPartialDate(d(1937, 7, 2), "DAY")).toBe("July 2, 1937");
    expect(formatPartialDate(d(1937, 7, 1), "MONTH")).toBe("July 1937");
    expect(formatPartialDate(d(1937, 1, 1), "YEAR")).toBe("1937");
    expect(formatPartialDate(d(1937, 1, 1), "UNKNOWN")).toBeNull();
    expect(formatPartialDate(null, "DAY")).toBeNull();
  });

  it("truncates to the known period", () => {
    expect(truncateToPrecision(d(1937, 7, 2), "YEAR")).toEqual(d(1937, 1, 1));
    expect(truncateToPrecision(d(1937, 7, 2), "MONTH")).toEqual(d(1937, 7, 1));
  });

  it("computes age only when certain", () => {
    const asOf = d(1992, 2, 1);
    expect(ageOn(d(1937, 7, 2), "DAY", asOf)).toBe(54);
    expect(ageOn(d(1937, 1, 31), "DAY", asOf)).toBe(55);
    expect(ageOn(d(1937, 1, 1), "YEAR", asOf)).toBeNull();
    expect(ageOn(d(1937, 2, 1), "MONTH", asOf)).toBeNull();
    expect(ageOn(d(1937, 7, 1), "MONTH", asOf)).toBe(54);
  });
});
