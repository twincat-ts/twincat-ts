import { type ArrayBounds, type Attributes, type NodeMeta, PlcArray } from "@twincat-ts/protocol";
import { describe, expect, it } from "vitest";

import { ReadOnlyMarks } from "../shared/read-only-marks.ts";
import { FakeLiveNode } from "../testing/fake-live-node.ts";
import { ownMarks } from "../testing/own-marks.ts";
import { ArrayCase } from "./array-case.ts";
import { BoolCells, IntegerCells } from "./cells/index.ts";

/** A test array node whose element nodes are fakes, built on first access and kept. */
class FakeArrayNode<Element> extends FakeLiveNode<unknown> {
  override readonly meta: NodeMeta;
  readonly bounds: readonly ArrayBounds[];
  readonly #elements = new Map<string, Element>();
  readonly #build: (path: string) => Element;

  constructor(
    path: string,
    typeName: string,
    bounds: readonly ArrayBounds[],
    build: (path: string) => Element,
    attributes: Attributes = {},
  ) {
    super(path, typeName);
    this.meta = { comment: undefined, attributes, type: { name: typeName, comment: undefined, attributes: {} } };
    this.bounds = bounds;
    this.#build = build;
  }

  at(...indices: number[]): Element {
    const path = `${this.path}[${indices.join(",")}]`;
    const existing = this.#elements.get(path);
    if (existing !== undefined) {
      return existing;
    }

    const created = this.#build(path);
    this.#elements.set(path, created);
    return created;
  }
}

/** `value`, which the test requires to be present. */
function present<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error("Expected a value.");
  }

  return value;
}

function intArray(path: string, bounds: readonly ArrayBounds[]): FakeArrayNode<FakeLiveNode<number>> {
  return new FakeArrayNode(path, "ARRAY OF INT", bounds, (elementPath) => new FakeLiveNode<number>(elementPath));
}

describe("ArrayCase", () => {
  const bounds = [
    { lower: -2, upper: 0 },
    { lower: 1, upper: 3 },
  ];

  it("checks each numeric cell against its own flat index", () => {
    const arrayCase = ArrayCase.flat(intArray("MAIN.arr2d", bounds), IntegerCells.int, ownMarks);
    const value = new PlcArray(bounds, [0, 1, 2, 3, 4, 5, 6, 7, 99]);

    const marks = arrayCase.addresses.map((address) => arrayCase.read(value, address).mark);

    expect(marks).toEqual(["✓", "✓", "✓", "✓", "✓", "✓", "✓", "✓", "✗"]);
  });

  it("shows no check marks for BOOL elements", () => {
    const flagBounds = [{ lower: 0, upper: 1 }];
    const node = new FakeArrayNode("MAIN.flags", "ARRAY [0..1] OF BOOL", flagBounds, (path) => new FakeLiveNode<boolean>(path, "BOOL"));
    const arrayCase = ArrayCase.flat(node, BoolCells.bool, ownMarks);

    const reading = arrayCase.read([true, false], arrayCase.addressAt(0));

    expect(reading.text).toBe("TRUE");
    expect(reading.mark).toBeUndefined();
  });

  it("shows an element of another family as absent", () => {
    const arrayCase = ArrayCase.flat(intArray("MAIN.arr", [{ lower: 0, upper: 1 }]), IntegerCells.int, ownMarks);

    const reading = arrayCase.read(["x", "y"], arrayCase.addressAt(1));

    expect(reading.text).toBe("?");
    expect(reading.mark).toBeUndefined();
  });

  it("fills the whole array in the generated shape", () => {
    const arrayCase = ArrayCase.flat(intArray("MAIN.arr2d", bounds), IntegerCells.int, ownMarks);
    const byIndex = present(IntegerCells.int.fills[0]);

    const value = arrayCase.filled(byIndex);

    expect(value).toBeInstanceOf(PlcArray);
    expect(arrayCase.addresses.every((address) => arrayCase.read(value, address).matches === true)).toBe(true);
  });

  it("writes one element through the element node at its PLC indices", () => {
    const node = intArray("MAIN.arr2d", bounds);
    const arrayCase = ArrayCase.flat(node, IntegerCells.int, ownMarks);

    const element = arrayCase.element(arrayCase.addressAt(4));

    expect(element.path).toBe("MAIN.arr2d[-1,2]");
    expect(element).toBe(node.at(-1, 2));
  });

  it("summarises a whole-array value by its first elements and its count", () => {
    const arrayCase = ArrayCase.flat(intArray("MAIN.arr2d", bounds), IntegerCells.int, ownMarks);
    const value = new PlcArray(bounds, [0, 1, 2, 3, 4, 5, 6, 7, 8]);

    expect(arrayCase.summary(value)).toBe("0, 1, 2, 3, … (9 elements)");
  });

  it("states the hmiReadOnly attribute as the reason writes are off", () => {
    const node = intArray("MAIN.arr", [{ lower: 0, upper: 1 }]);
    const readOnly = new FakeArrayNode(
      "MAIN.fixed",
      "T_Vector3",
      [{ lower: 0, upper: 1 }],
      (path) => new FakeLiveNode<number>(path),
      { hmiReadOnly: true },
    );

    expect(ArrayCase.flat(node, IntegerCells.int, ownMarks).readOnlyReason).toBeUndefined();
    expect(ArrayCase.flat(readOnly, IntegerCells.int, ownMarks).readOnlyReason).toBe("Read-only: the PLC marks this array hmiReadOnly.");
  });

  it("takes its read-only answer from the marks it was given, for a nested array too", () => {
    const everything = new ReadOnlyMarks(() => true);
    const nested = new FakeArrayNode("MAIN.nested", "ARRAY [0..1] OF ARRAY [1..2] OF WORD", [{ lower: 0, upper: 1 }], (path) =>
      intArray(path, [{ lower: 1, upper: 2 }]),
    );

    expect(ArrayCase.flat(intArray("MAIN.arr", [{ lower: 0, upper: 1 }]), IntegerCells.int, everything).readOnlyReason).toBeDefined();
    expect(ArrayCase.nested(nested, IntegerCells.word, everything).readOnlyReason).toBeDefined();
  });

  describe("for an array of arrays", () => {
    const outerBounds = [{ lower: -1, upper: 1 }];
    const innerBounds = [{ lower: 1, upper: 2 }];
    const node = new FakeArrayNode("MAIN.nested", "ARRAY [-1..1] OF ARRAY [1..2] OF WORD", outerBounds, (path) =>
      intArray(path, innerBounds),
    );
    const arrayCase = ArrayCase.nested(node, IntegerCells.word, ownMarks);

    it("nests one inner grid per outer cell, counting flat indices across them", () => {
      const lastOuter = present(arrayCase.grid.cells[2]);
      const lastInner = present(arrayCase.innerGrid(lastOuter));

      expect(lastInner.cells.map((cell) => cell.flatIndex)).toEqual([4, 5]);
    });

    it("labels each element with its outer and inner indices", () => {
      const labels = arrayCase.addresses.map((address) => address.label);

      expect(labels).toEqual(["[-1][1]", "[-1][2]", "[0][1]", "[0][2]", "[1][1]", "[1][2]"]);
    });

    it("reads and fills elements through both levels", () => {
      const byIndex = present(IntegerCells.word.fills[0]);

      const value = arrayCase.filled(byIndex);
      const texts = arrayCase.addresses.map((address) => arrayCase.read(value, address).text);

      expect(texts).toEqual(["0", "1", "2", "3", "4", "5"]);
    });

    it("finds the element node through the outer and inner indices", () => {
      const element = arrayCase.element(arrayCase.addressAt(3));

      expect(element.path).toBe("MAIN.nested[0][2]");
    });
  });
});
