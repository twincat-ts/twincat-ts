import type { ArrayBounds } from "@twincat-ts/protocol";

import type { LiveNode } from "../shared/live-node.ts";
import { ReadOnlyMarks } from "../shared/read-only-marks.ts";
import { ArrayGrid, type GridCell } from "./array-grid.ts";
import { CellAddress } from "./cell-address.ts";
import { CellReading } from "./cell-reading.ts";
import type { ArrayFill, CellKind } from "./cells/index.ts";

/** Elements a write summary names before it gives the count instead. */
const summaryElements = 4;

/** An array node whose elements are values: its bounds and its element nodes. */
export interface FlatArrayNode<E> extends LiveNode<unknown> {
  /** Index range of each dimension, outermost first. */
  readonly bounds: readonly ArrayBounds[];
  at(...indices: number[]): LiveNode<E>;
}

/** An array node whose elements are arrays of values. */
export interface NestedArrayNode<E> extends LiveNode<unknown> {
  /** Index range of each dimension, outermost first. */
  readonly bounds: readonly ArrayBounds[];
  at(...indices: number[]): ElementArrayNode<E>;
}

/** The element node of an array of arrays. */
interface ElementArrayNode<E> {
  readonly bounds: readonly ArrayBounds[];
  at(...indices: number[]): LiveNode<E>;
}

/** Finds the element node at an address. */
type ElementLookup<E> = (address: CellAddress) => LiveNode<E>;

/** One PLC array as a grid: its node, its element family, its grids and every element address. */
export class ArrayCase<E> {
  readonly node: LiveNode<unknown>;
  readonly kind: CellKind<E>;
  /** The outer grid; for an array of arrays, each of its cells holds an inner grid. */
  readonly grid: ArrayGrid;
  /** Every element, in flat-index order. */
  readonly addresses: readonly CellAddress[];
  readonly #inners: ReadonlyMap<GridCell, ArrayGrid>;
  readonly #lookup: ElementLookup<E>;
  readonly #marks: ReadOnlyMarks;

  /**
   * @param node The whole-array node, which the fills write and the row state follows.
   * @param kind How the elements display, read free entry and fill.
   * @param grid The outer grid, on the node's bounds.
   * @param innerBounds The bounds of each element array, or `undefined` for a flat array.
   * @param lookup Finds the element node a clicked cell writes.
   * @param marks Which nodes the PLC marks read-only.
   */
  constructor(
    node: LiveNode<unknown>,
    kind: CellKind<E>,
    grid: ArrayGrid,
    innerBounds: readonly ArrayBounds[] | undefined,
    lookup: ElementLookup<E>,
    marks: ReadOnlyMarks,
  ) {
    this.node = node;
    this.kind = kind;
    this.grid = grid;
    this.#lookup = lookup;
    this.#marks = marks;

    this.#inners = innerGrids(grid, innerBounds);
    this.addresses = grid.cells.flatMap((outer) => {
      const inner = this.#inners.get(outer);
      if (inner === undefined) {
        return [new CellAddress(outer, undefined)];
      }

      return inner.cells.map((cell) => new CellAddress(outer, cell));
    });
  }

  /**
   * The case for an array of values.
   * @param node The whole-array node.
   * @param kind How the elements display, read free entry and fill.
   * @param marks Which nodes the PLC marks read-only.
   */
  static flat<E>(node: FlatArrayNode<E>, kind: CellKind<E>, marks: ReadOnlyMarks): ArrayCase<E> {
    const grid = new ArrayGrid(node.bounds);
    return new ArrayCase(node, kind, grid, undefined, (address) => node.at(...address.outer.indices), marks);
  }

  /**
   * The case for an array of arrays, whose grids nest one level.
   * @param node The whole-array node.
   * @param kind How the elements display, read free entry and fill.
   * @param marks Which nodes the PLC marks read-only.
   */
  static nested<E>(node: NestedArrayNode<E>, kind: CellKind<E>, marks: ReadOnlyMarks): ArrayCase<E> {
    const grid = new ArrayGrid(node.bounds);
    const first = node.at(...node.bounds.map(({ lower }) => lower));
    const lookup: ElementLookup<E> = (address) => {
      const element = node.at(...address.outer.indices);
      return element.at(...(address.inner?.indices ?? []));
    };
    return new ArrayCase(node, kind, grid, first.bounds, lookup, marks);
  }

  /** The type as the header shows it, such as `ARRAY [-2..0,1..3] OF INT`. */
  get typeName(): string {
    return this.node.meta.type.name;
  }

  /** Why the array takes no writes at all, whatever its row state, or `undefined` when it does. */
  get readOnlyReason(): string | undefined {
    return this.#marks.covers(this.node) ? ReadOnlyMarks.arrayNote : undefined;
  }

  /** The inner grid an outer cell holds, or `undefined` for a flat array. */
  innerGrid(outer: GridCell): ArrayGrid | undefined {
    return this.#inners.get(outer);
  }

  /** The address of the element at `flatIndex`; throws `RangeError` outside the array. */
  addressAt(flatIndex: number): CellAddress {
    const address = this.addresses[flatIndex];
    if (address === undefined) {
      throw new RangeError(`${this.node.path} has no element at flat index ${String(flatIndex)}.`);
    }

    return address;
  }

  /** The node of one element, which a clicked cell writes. */
  element(address: CellAddress): LiveNode<E> {
    return this.#lookup(address);
  }

  /** The element at `address` within the whole-array `value`, or `undefined` when absent or of another family. */
  elementOf(value: unknown, address: CellAddress): E | undefined {
    const outer = this.grid.elementAt(value, address.outer.indices);
    const inner = address.inner;
    const item = inner === undefined ? outer : this.innerGrid(address.outer)?.elementAt(outer, inner.indices);
    return this.kind.is(item) ? item : undefined;
  }

  /** The cell at `address` as the grid shows it within `value`, with its check mark computed here. */
  read(value: unknown, address: CellAddress): CellReading {
    const element = this.elementOf(value, address);
    if (element === undefined) {
      return new CellReading(address, undefined, undefined);
    }

    const expected = this.kind.fromIndex(address.flatIndex);
    const matches = expected === undefined ? undefined : element === expected;
    return new CellReading(address, this.kind.text(element), matches);
  }

  /** The whole-array value `fill` writes, shaped as the generated type. */
  filled(fill: ArrayFill<E>): unknown {
    const elementsOf = (outer: GridCell): unknown => {
      const inner = this.innerGrid(outer);
      if (inner === undefined) {
        return fill.element(outer.flatIndex);
      }

      return inner.build(inner.cells.map((cell) => fill.element(cell.flatIndex)));
    };

    return this.grid.build(this.grid.cells.map(elementsOf));
  }

  /** A whole-array value in one line, such as `0, 1, 2, 3, … (11 elements)`. */
  summary(value: unknown): string {
    const shown = this.addresses.slice(0, summaryElements).map((address) => this.read(value, address).text);
    const count = this.addresses.length;
    if (count <= summaryElements) {
      return shown.join(", ");
    }

    return `${shown.join(", ")}, … (${String(count)} elements)`;
  }
}

/** The inner grid of each outer cell, each based at its first element's flat index; empty for a flat array. */
function innerGrids(outer: ArrayGrid, innerBounds: readonly ArrayBounds[] | undefined): Map<GridCell, ArrayGrid> {
  const inners = new Map<GridCell, ArrayGrid>();
  if (innerBounds === undefined) {
    return inners;
  }

  const innerSize = new ArrayGrid(innerBounds).length;
  for (const cell of outer.cells) {
    inners.set(cell, new ArrayGrid(innerBounds, cell.offset * innerSize));
  }

  return inners;
}
