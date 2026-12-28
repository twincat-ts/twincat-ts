import { describe, expect, it } from "vitest";

import { sameValue } from "./same-value.ts";

describe("sameValue", () => {
  it("compares simple values by their bytes", () => {
    expect(sameValue(5, 5)).toBe(true);
    expect(sameValue(5n, 5n)).toBe(true);
    expect(sameValue(NaN, NaN)).toBe(true);
    expect(sameValue(0, -0)).toBe(false);
    expect(sameValue(5, 5n)).toBe(false);
    expect(sameValue(undefined, 0)).toBe(false);
  });

  it("compares structs and arrays member by member", () => {
    expect(sameValue({ X: 1, Y: [1, 2] }, { Y: [1, 2], X: 1 })).toBe(true);
    expect(sameValue({ X: 1, Y: [1, 2] }, { X: 1, Y: [1, 3] })).toBe(false);
    expect(sameValue([1, 2], [1, 2, 3])).toBe(false);
    expect(sameValue({ X: undefined }, { Y: undefined })).toBe(false);
  });
});
