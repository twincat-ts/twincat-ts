import type { ArrayNode } from "@twincat-ts/react";
import { ArrayGrid, type GridCell, type LiveNode } from "@twincat-ts/react-ui";

import { ArrayWriteNode, type CellValues } from "./array-write-node.ts";
import { arrayNodeOf, sizeText } from "./array-shape.ts";
import { FloatRow } from "./float-row.ts";
import { IntegerRow } from "./integer-row.ts";
import type { LiveRowModel } from "./row-model.ts";

/** An array of values, shown as a grid; an array of arrays lays its inner arrays out as further dimensions. */
export class ArrayRow {
  readonly node: LiveNode<unknown>;
  readonly typeLabel: string;
  /** The size, such as `3 × 3 elements`. */
  readonly summary: string;
  /** Every element, by the PLC's own indices of every level. */
  readonly grid: ArrayGrid;
  /** How each element displays and reads typed text. */
  readonly element: LiveRowModel<unknown>;
  /** Takes the changed elements as one write. */
  readonly writeNode: ArrayWriteNode;
  readonly #root: ArrayNode<unknown>;
  /** One grid per level, outermost first. */
  readonly #levels: readonly ArrayGrid[];

  /**
   * @param node The whole array.
   * @param elementRowOf Builds the row model of an element, which every element shares.
   */
  constructor(node: ArrayNode<unknown>, elementRowOf: (element: LiveNode<unknown>) => LiveRowModel<unknown>) {
    this.node = node;
    this.typeLabel = node.meta.type.name;
    this.#root = node;
    this.#levels = levelsOf(node);
    this.grid = new ArrayGrid(this.#levels.flatMap((level) => level.bounds));
    this.summary = sizeText(this.grid.bounds);
    this.element = elementRowOf(this.elementNode(this.#first));
    this.writeNode = new ArrayWriteNode(this);
  }

  /** The element as structured text names it, such as `[1, 2]`, or `[0][3]` in an array of arrays. */
  label(cell: GridCell): string {
    return this.#indicesByLevel(cell.indices)
      .map((indices) => `[${indices.join(", ")}]`)
      .join("");
  }

  /** `values` by the cell each one's label names. */
  cellValues(values: ReadonlyMap<string, unknown>): CellValues {
    const changed = this.grid.cells.filter((cell) => values.has(this.label(cell)));
    return new Map(changed.map((cell) => [cell, values.get(this.label(cell))]));
  }

  /** Whether an element can hold its own position in the array, as a number can. */
  get countable(): boolean {
    return this.element instanceof IntegerRow || this.element instanceof FloatRow;
  }

  /** The node of one element, which a write of that element alone goes through. */
  elementNode(cell: GridCell): LiveNode<unknown> {
    return this.#indicesByLevel(cell.indices).reduce<LiveNode<unknown>>((node, indices) => {
      const array = arrayNodeOf(node);
      return array === undefined ? node : array.at(...indices);
    }, this.#root);
  }

  /** The element at `cell` within the whole-array `value`; `undefined` when absent. */
  elementOf(value: unknown, cell: GridCell): unknown {
    const byLevel = this.#indicesByLevel(cell.indices);
    return this.#levels.reduce((held, level, depth) => level.elementAt(held, byLevel[depth] ?? []), value);
  }

  /** A copy of the whole-array `value` with `changes` in place, shaped as the generated type. */
  withElements(value: unknown, changes: CellValues): unknown {
    const elements = this.grid.cells.map((cell) => (changes.has(cell) ? changes.get(cell) : this.elementOf(value, cell)));
    return this.#levels.reduceRight<readonly unknown[]>((held, level) => builtFrom(level, held), elements)[0];
  }

  get #first(): GridCell {
    const [first] = this.grid.cells;
    if (first === undefined) {
      throw new RangeError(`${this.node.path} has no elements.`);
    }

    return first;
  }

  #indicesByLevel(indices: readonly number[]): readonly (readonly number[])[] {
    let start = 0;
    return this.#levels.map(({ bounds }) => {
      const own = indices.slice(start, start + bounds.length);
      start += bounds.length;
      return own;
    });
  }
}

/** The grid of `node` and of each array below it, outermost first. */
function levelsOf(node: ArrayNode<unknown>): ArrayGrid[] {
  const inner = arrayNodeOf(node.at(...node.bounds.map(({ lower }) => lower)));
  return [new ArrayGrid(node.bounds), ...(inner === undefined ? [] : levelsOf(inner))];
}

/** `held` in row-major order as arrays of the shape of `level`. */
function builtFrom(level: ArrayGrid, held: readonly unknown[]): readonly unknown[] {
  const count = held.length / level.length;
  return Array.from({ length: count }, (_, part) => level.build(held.slice(part * level.length, (part + 1) * level.length)));
}
