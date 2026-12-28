import { describe, expect, it } from "vitest";
import { diff, parseCsv, parseHistorical } from "./parse";

const HEAD = "driver,series,year,starts,wins,top5,top10,laps_led,source_title,source_url,confidence,last_verified";

describe("parseCsv", () => {
  it("handles quotes, doubled quotes and CRLF", () => {
    expect(parseCsv('a,"b, c","d ""e"""\r\n1,2,3\r\n')).toEqual([["a", "b, c", 'd "e"'], ["1", "2", "3"]]);
  });
});

describe("parseHistorical", () => {
  it("parses a verified line; blank figures stay unknown, not zero", () => {
    const { lines } = parseHistorical(`${HEAD}\nDale Earnhardt,cup,1987,29,11,21,24,,Racing Reference,https://example.org/x,VERIFIED,2026-12-20`);
    const l = lines[0]!;
    expect(l.errors).toEqual([]);
    expect(l.values).toEqual({ starts: 29, wins: 11, top5: 21, top10: 24 });
    expect(l.values.lapsLed).toBeUndefined();
    expect(l.completeFields).toEqual(["starts", "wins", "top5", "top10"]);
  });

  it("requires a source and a confidence; unverified lines are flagged", () => {
    const { lines } = parseHistorical(`${HEAD}\nA,cup,1987,10,1,2,3,,,,UNVERIFIED,`);
    expect(lines[0]!.errors).toContain("No source: every figure needs one.");
    expect(lines[0]!.warnings.join(" ")).toMatch(/Not verified/);
    expect(parseHistorical("driver,series\nA,cup").errors[0]).toMatch(/Missing columns: source_title, confidence/);
  });

  it("rejects impossible or malformed figures and duplicates", () => {
    const { lines } = parseHistorical(`${HEAD}\nA,cup,1987,10,11,2,3,,S,,VERIFIED,2026-01-01\nA,cup,1987,10,1,5,3,,S,,VERIFIED,2026-01-01\nB,cup,87,x,1,1,1,,S,ftp://x,MAYBE,yesterday`);
    expect(lines[0]!.errors).toContain("More wins than starts.");
    expect(lines[1]!.errors).toEqual(expect.arrayContaining(["More top fives than top tens.", "Duplicate of row 2."]));
    expect(lines[2]!.errors.length).toBeGreaterThanOrEqual(5);
  });
});

describe("diff", () => {
  it("says which side is higher without judging; unknown gives no verdict", () => {
    expect(diff(12, 11)).toEqual({ delta: 1, higher: "REWRITTEN" });
    expect(diff(3, 5)).toEqual({ delta: -2, higher: "REAL" });
    expect(diff(4, 4)).toEqual({ delta: 0, higher: "EVEN" });
    expect(diff(null, 4)).toEqual({ delta: null, higher: null });
    expect(diff(4, null).higher).toBeNull();
  });
});
