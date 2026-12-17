import { describe, expect, it } from "vitest";
import { displayName, fmtInt, fmtMoney, ordinal, yearRange } from "./format";

describe("format", () => {
  it("keeps unknown distinct from zero", () => {
    expect(fmtInt(null)).toBeNull();
    expect(fmtInt(undefined)).toBeNull();
    expect(fmtInt(0)).toBe("0");
    expect(fmtMoney(null)).toBeNull();
    expect(fmtMoney("0")).toBe("$0");
    expect(fmtMoney("1250.50")).toBe("$1,250.50");
  });
  it("formats ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal)).toEqual([
      "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st",
    ]);
  });
  it("formats names and year ranges", () => {
    expect(displayName({ firstName: "Bobby", lastName: "Allison", suffix: "Jr." })).toBe("Bobby Allison Jr.");
    expect(yearRange(1949, null)).toBe("1949–");
    expect(yearRange(1950, 1950)).toBe("1950");
    expect(yearRange(null, null)).toBeNull();
  });
});
