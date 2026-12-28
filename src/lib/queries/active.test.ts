import { describe, expect, it } from "vitest";
import { splitList, type ActiveSplit } from "./active";

describe("splitList", () => {
  const s: ActiveSplit = { year: 1992, active: new Set(["a", "c"]), raced: new Set(["a", "b", "c"]) };
  it("puts the active ones first, then those who raced before, and leaves out anyone who never raced", () => {
    const items = ["a", "b", "c", "d"].map((id) => ({ id }));
    expect(splitList(items, s)).toEqual({ active: [{ id: "a" }, { id: "c" }], former: [{ id: "b" }] });
  });
});
