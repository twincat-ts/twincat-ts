import { describe, expect, it } from "vitest";

import { ArrayDim, splitOuterArray } from "./array-dim.ts";

describe("ArrayDim", () => {
  it("derives the upper bound of a zero-based dimension", () => {
    const dim = new ArrayDim(0, 8);

    expect(dim.upperBound).toBe(7);
    expect(dim.isZeroBased).toBe(true);
  });

  it("derives the upper bound of a non-zero-based dimension", () => {
    const dim = new ArrayDim(3, 3);

    expect(dim.upperBound).toBe(5);
    expect(dim.isZeroBased).toBe(false);
  });

  it("allows a negative lower bound", () => {
    expect(new ArrayDim(-2, 5).upperBound).toBe(2);
  });
});

describe("splitOuterArray", () => {
  it("keeps every dimension of a multi-dimensional array in the outer array", () => {
    const dims = [new ArrayDim(1, 2), new ArrayDim(-1, 3)];

    expect(splitOuterArray(dims)).toEqual({ outer: dims, inner: [] });
  });

  it("splits an array of arrays at the first deeper level", () => {
    const outer = new ArrayDim(-1, 3, 0);
    const inner = [new ArrayDim(1, 2, 1), new ArrayDim(0, 4, 1)];

    expect(splitOuterArray([outer, ...inner])).toEqual({ outer: [outer], inner });
  });

  it("splits no dimensions into two empty lists", () => {
    expect(splitOuterArray([])).toEqual({ outer: [], inner: [] });
  });
});
