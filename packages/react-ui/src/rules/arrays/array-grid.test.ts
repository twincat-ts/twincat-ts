import { PlcArray } from "@twincat-ts/protocol";
import { describe, expect, it } from "vitest";

import { ArrayGrid } from "./array-grid.ts";

describe("ArrayGrid", () => {
  it("lays a one-dimensional array out as one row on the PLC's indices", () => {
    const grid = new ArrayGrid([{ lower: -2, upper: 1 }]);
    const [slice] = grid.slices;

    expect(grid.slices).toHaveLength(1);
    expect(slice?.title).toBeUndefined();
    expect(slice?.hasRowAxis).toBe(false);
    expect(slice?.columns).toEqual([-2, -1, 0, 1]);
    expect(slice?.rows[0]?.cells.map((cell) => cell.flatIndex)).toEqual([0, 1, 2, 3]);
  });

  it("puts the first dimension on the rows and the second on the columns", () => {
    const grid = new ArrayGrid([
      { lower: -2, upper: 0 },
      { lower: 1, upper: 3 },
    ]);
    const [slice] = grid.slices;

    expect(slice?.rows.map((row) => row.index)).toEqual([-2, -1, 0]);
    expect(slice?.columns).toEqual([1, 2, 3]);
    expect(slice?.rows[2]?.cells.map((cell) => cell.label)).toEqual(["[0, 1]", "[0, 2]", "[0, 3]"]);
    expect(slice?.rows[2]?.cells.map((cell) => cell.flatIndex)).toEqual([6, 7, 8]);
  });

  it("stacks three dimensions as one slice per leading index, titled with it", () => {
    const grid = new ArrayGrid([
      { lower: 1, upper: 2 },
      { lower: -1, upper: 1 },
      { lower: 3, upper: 4 },
    ]);

    expect(grid.slices.map((slice) => slice.title)).toEqual(["[1, -1..1, 3..4]", "[2, -1..1, 3..4]"]);
    expect(grid.slices[1]?.rows[0]?.cells[0]?.indices).toEqual([2, -1, 3]);
    expect(grid.slices[1]?.rows[0]?.cells[0]?.flatIndex).toBe(6);
  });

  it("counts flat indices from its base", () => {
    const grid = new ArrayGrid([{ lower: 1, upper: 2 }], 4);

    expect(grid.cells.map((cell) => [cell.offset, cell.flatIndex])).toEqual([
      [0, 4],
      [1, 5],
    ]);
  });

  it("states its declared bounds", () => {
    const grid = new ArrayGrid([
      { lower: -2, upper: 0 },
      { lower: 1, upper: 3 },
    ]);

    expect(grid.declaration).toBe("[-2..0, 1..3]");
  });

  it("reads elements by PLC index from a PlcArray and from 0-based nested lists", () => {
    const offset = new ArrayGrid([{ lower: -1, upper: 1 }]);
    const zeroBased = new ArrayGrid([
      { lower: 0, upper: 1 },
      { lower: 0, upper: 2 },
    ]);

    expect(offset.elementAt(new PlcArray(offset.bounds, [7, 8, 9]), [-1])).toBe(7);
    expect(zeroBased.elementAt([[1, 2, 3], [4, 5, 6]], [1, 2])).toBe(6);
    expect(zeroBased.elementAt([[1, 2, 3]], [1, 2])).toBeUndefined();
  });

  it("builds a PlcArray when a lower bound is not 0, and nested lists otherwise", () => {
    const offset = new ArrayGrid([
      { lower: 1, upper: 2 },
      { lower: 0, upper: 1 },
    ]);
    const zeroBased = new ArrayGrid([
      { lower: 0, upper: 1 },
      { lower: 0, upper: 1 },
    ]);

    const built = offset.build([0, 1, 2, 3]);

    expect(built).toBeInstanceOf(PlcArray);
    expect(offset.elementAt(built, [2, 0])).toBe(2);
    expect(zeroBased.build([0, 1, 2, 3])).toEqual([
      [0, 1],
      [2, 3],
    ]);
  });

  it("refuses a build with the wrong element count", () => {
    const grid = new ArrayGrid([{ lower: 0, upper: 2 }]);

    expect(() => grid.build([1, 2])).toThrow(RangeError);
  });
});
