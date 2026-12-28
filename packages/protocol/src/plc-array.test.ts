import { describe, expect, it } from "vitest";

import { PlcArray } from "./plc-array.ts";

describe("PlcArray", () => {
  it("addresses a non-zero-based array by PLC index", () => {
    const array = new PlcArray([{ lower: 5, upper: 7 }], [50, 60, 70]);

    expect(array.length).toBe(3);
    expect(array.at(5)).toBe(50);
    expect(array.at(7)).toBe(70);
    expect(array.at(4)).toBeUndefined();
    expect(array.at(8)).toBeUndefined();
    expect(array.at(5.5)).toBeUndefined();
  });

  it("addresses negative bounds", () => {
    const array = new PlcArray([{ lower: -2, upper: 1 }], ["a", "b", "c", "d"]);

    expect(array.at(-2)).toBe("a");
    expect(array.at(0)).toBe("c");
    expect([...array.entries()]).toEqual([
      [[-2], "a"],
      [[-1], "b"],
      [[0], "c"],
      [[1], "d"],
    ]);
  });

  it("addresses a multi-dimensional array in row-major order", () => {
    const bounds = [
      { lower: 1, upper: 2 },
      { lower: 3, upper: 5 },
    ];
    const array = new PlcArray(bounds, [13, 14, 15, 23, 24, 25]);

    expect(array.length).toBe(6);
    expect(array.at(1, 3)).toBe(13);
    expect(array.at(2, 4)).toBe(24);
    expect(array.at(2, 6)).toBeUndefined();
    expect([...array.entries()].map(([indices]) => indices.join(","))).toEqual(["1,3", "1,4", "1,5", "2,3", "2,4", "2,5"]);
  });

  it("yields each value with its own indices", () => {
    const array = new PlcArray([{ lower: 1, upper: 2 }], [true, false]);

    const entries = [...array.entries()];
    const first = entries[0];
    first?.[0].push(9);

    expect(entries[1]?.[0]).toEqual([2]);
    expect([...array.entries()][0]?.[0]).toEqual([1]);
  });

  it("keeps its own copy of the bounds and values", () => {
    const bounds = [{ lower: 1, upper: 2 }];
    const values = [10, 20];
    const array = new PlcArray(bounds, values);

    bounds[0] = { lower: 0, upper: 1 };
    values[0] = 99;
    values.push(30);

    expect(array.bounds).toEqual([{ lower: 1, upper: 2 }]);
    expect(array.at(1)).toBe(10);
    expect([...array.entries()]).toEqual([
      [[1], 10],
      [[2], 20],
    ]);
  });

  it("rejects the wrong number of indices", () => {
    const array = new PlcArray([{ lower: 0, upper: 1 }], [1, 2]);

    expect(() => array.at()).toThrow(RangeError);
    expect(() => array.at(0, 0)).toThrow(RangeError);
  });

  it("rejects values that do not fill the bounds", () => {
    expect(() => new PlcArray([{ lower: 1, upper: 3 }], [1, 2])).toThrow(RangeError);
    expect(() => new PlcArray([{ lower: 3, upper: 1 }], [])).toThrow(RangeError);
    expect(() => new PlcArray([], [1])).toThrow(RangeError);
  });

  it("has no numeric index signature", () => {
    const array = new PlcArray([{ lower: 5, upper: 6 }], [50, 60]);

    // @ts-expect-error: PlcArray must not have a numeric index signature, so arr[0] is a compile error
    const zeroBased: unknown = array[0];

    expect(zeroBased).toBeUndefined();
  });
});
