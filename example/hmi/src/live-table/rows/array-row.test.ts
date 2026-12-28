import { PlcArray } from "@twincat-ts/protocol";
import { connect, createRoot, observe, PlcConnection } from "@twincat-ts/react";
import type { GridCell } from "@twincat-ts/react-ui";
import { afterEach, describe, expect, it, vi } from "vitest";

import { descriptor } from "../../generated/plc/descriptor.ts";
import type { PlcTree } from "../../generated/plc/tree.ts";
import { HandGateway } from "../../shared/hand-gateway.ts";
import { ArrayRow } from "./array-row.ts";
import { entryOf } from "./entry-of.ts";

const plc = createRoot<PlcTree>(descriptor);
const arrays = plc.TestGlobals.TestArrays;

afterEach(() => {
  PlcConnection.current?.close();
});

function arrayOf(node: Parameters<typeof entryOf>[0]): ArrayRow {
  const entry = entryOf(node);
  if (!(entry instanceof ArrayRow)) {
    throw new Error(`${entry.node.path} has no grid.`);
  }

  return entry;
}

function cellAt(array: ArrayRow, label: string): GridCell {
  const found = array.grid.cells.find((cell) => array.label(cell) === label);
  if (found === undefined) {
    throw new Error(`${array.node.path} has no element ${label}.`);
  }

  return found;
}

describe("ArrayRow", () => {
  it("states its size per dimension", () => {
    expect(arrayOf(arrays.Negative).summary).toBe("11 elements");
    expect(arrayOf(arrays.Grid).summary).toBe("2 × 3 × 2 elements");
    expect(arrayOf(arrays.Nested).summary).toBe("3 × 4 elements");
  });

  it("names elements by the PLC's own indices of every level", () => {
    const grid = arrayOf(arrays.Grid);
    const nested = arrayOf(arrays.NestedOffset);

    expect(grid.elementNode(cellAt(grid, "[2, -1, 4]")).path).toBe("TestGlobals.TestArrays.Grid[2,-1,4]");
    expect(nested.elementNode(cellAt(nested, "[-1][2]")).path).toBe("TestGlobals.TestArrays.NestedOffset[-1][2]");
  });

  it("reads each element of a whole value, whichever shape carries it", () => {
    const nested = arrayOf(arrays.Nested);
    const offset = arrayOf(arrays.NestedOffset);
    const inner = (...elements: number[]) => new PlcArray([{ lower: 1, upper: 2 }], elements);
    const offsetValue = new PlcArray([{ lower: -1, upper: 1 }], [inner(1, 2), inner(3, 4), inner(5, 6)]);

    expect(nested.elementOf([[0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11]], cellAt(nested, "[1][2]"))).toBe(6);
    expect(offset.elementOf(offsetValue, cellAt(offset, "[0][2]"))).toBe(4);
  });

  it("changes elements in a copy of the generated shape", () => {
    const nested = arrayOf(arrays.Nested);
    const live = [[0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11]];
    const changed = nested.withElements(live, new Map([[cellAt(nested, "[2][0]"), 99]]));

    expect(changed).toEqual([[0, 1, 2, 3], [4, 5, 6, 7], [99, 9, 10, 11]]);
    expect(live[2]?.[0]).toBe(8);
  });

  it("changes elements of an array whose bounds do not start at 0", () => {
    const matrix = arrayOf(plc.MAIN.Matrix);
    const bounds = [{ lower: 1, upper: 3 }, { lower: 1, upper: 3 }];
    const changed = matrix.withElements(new PlcArray(bounds, [1, 0, 0, 0, 1, 0, 0, 0, 1]), new Map([[cellAt(matrix, "[2, 3]"), 2.5]]));

    expect(changed).toEqual(new PlcArray(bounds, [1, 0, 0, 0, 1, 2.5, 0, 0, 1]));
  });
});

describe("ArrayWriteNode", () => {
  /** An array live over a hand gateway, with its writes spied on. */
  function liveArray() {
    const tree = createRoot<PlcTree>(descriptor);
    const gateway = new HandGateway();
    const write = vi.spyOn(gateway, "write");
    connect(tree, { transport: gateway });
    const array = arrayOf(tree.TestGlobals.TestComponentD.TestArrayDINT);
    observe(() => array.node.value, () => undefined);
    gateway.startSession();
    gateway.emit({ op: "values", updates: [{ path: array.node.path, seq: 1, value: [0, 0, 0, 0, 0, 0, -1] }] });
    return { array, write };
  }

  it("writes one element by its own path", async () => {
    const { array, write } = liveArray();

    await array.writeNode.set(new Map([[cellAt(array, "[3]"), 7]]));

    expect(write).toHaveBeenCalledExactlyOnceWith("TestGlobals.TestComponentD.TestArrayDINT[3]", 7);
  });

  it("writes several elements as one write of the whole array", async () => {
    const { array, write } = liveArray();

    await array.writeNode.set(new Map([[cellAt(array, "[0]"), 5], [cellAt(array, "[3]"), 7]]));

    expect(write).toHaveBeenCalledExactlyOnceWith("TestGlobals.TestComponentD.TestArrayDINT", [5, 0, 0, 7, 0, 0, -1]);
  });

  it("knows when the PLC already holds every change", () => {
    const { array } = liveArray();

    expect(array.writeNode.holds(new Map([[cellAt(array, "[6]"), -1]]))).toBe(true);
    expect(array.writeNode.holds(new Map([[cellAt(array, "[6]"), 0]]))).toBe(false);
  });
});
