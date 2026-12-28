import { type ElementDescriptor, PlcArray } from "@twincat-ts/protocol";
import { describe, expect, it } from "vitest";

import { fromWire, toWire } from "./value-shape.ts";

const meta = { comment: undefined, attributes: {}, type: { name: "INT", comment: undefined, attributes: {} } };
const leaf: ElementDescriptor = { kind: "leaf", meta };

function array(bounds: { lower: number; upper: number }[], element: ElementDescriptor = leaf): ElementDescriptor {
  return { kind: "array", meta, bounds, element };
}

describe("fromWire", () => {
  it("passes leaves and 0-based arrays through, nested by dimension", () => {
    const zeroBased = array([
      { lower: 0, upper: 1 },
      { lower: 0, upper: 1 },
    ]);

    expect(fromWire(leaf, 3)).toBe(3);
    expect(fromWire(zeroBased, [[1, 2], [3, 4]])).toEqual([[1, 2], [3, 4]]);
  });

  it("wraps arrays with a non-zero lower bound, inside structs and arrays too", () => {
    const bounds = [{ lower: 1, upper: 2 }];
    const shifted = array(bounds);
    const outer = array([{ lower: 0, upper: 1 }], shifted);
    const struct: ElementDescriptor = { kind: "struct", meta, members: [{ ...shifted, segment: "inner" }] };

    const nested = fromWire(outer, [[1, 2], [3, 4]]);
    const record = fromWire(struct, { inner: [5, 6] });

    expect(nested).toEqual([new PlcArray(bounds, [1, 2]), new PlcArray(bounds, [3, 4])]);
    expect(record).toEqual({ inner: new PlcArray(bounds, [5, 6]) });
  });

  it("leaves a value that does not match its descriptor unchanged", () => {
    const struct: ElementDescriptor = { kind: "struct", meta, members: [] };

    expect(fromWire(array([{ lower: 1, upper: 1 }]), 7)).toBe(7);
    expect(fromWire(struct, null)).toBeNull();
  });
});

describe("toWire", () => {
  it("nests a multi-dimensional PlcArray row by row", () => {
    const bounds = [
      { lower: 1, upper: 2 },
      { lower: 3, upper: 5 },
    ];

    const wire = toWire(array(bounds), new PlcArray(bounds, [1, 2, 3, 4, 5, 6]));

    expect(wire).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]);
  });

  it("keeps only the struct members the value holds", () => {
    const struct: ElementDescriptor = {
      kind: "struct",
      meta,
      members: [
        { kind: "leaf", segment: "a", meta },
        { kind: "leaf", segment: "b", meta },
      ],
    };

    expect(toWire(struct, { a: 1 })).toEqual({ a: 1 });
  });

  it("round-trips a non-zero-based array", () => {
    const descriptor = array([{ lower: -1, upper: 1 }]);

    const value = fromWire(descriptor, [7, 8, 9]);

    expect(toWire(descriptor, value)).toEqual([7, 8, 9]);
  });
});
