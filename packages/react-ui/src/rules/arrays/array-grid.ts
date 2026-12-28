import { type ArrayBounds, PlcArray } from "@twincat-ts/protocol";

/** One element position of a grid, addressed by the PLC's own indices. */
export class GridCell {
  /** The PLC index per dimension of this grid, outermost first. */
  readonly indices: readonly number[];
  /** The position in row-major order within this grid, from 0. */
  readonly offset: number;
  /** The position in row-major order within the whole array, counting enclosing grids. */
  readonly flatIndex: number;

  constructor(indices: readonly number[], offset: number, flatIndex: number) {
    this.indices = indices;
    this.offset = offset;
    this.flatIndex = flatIndex;
  }

  /** The indices as structured text writes them, such as `[-1, 2]`. */
  get label(): string {
    return `[${this.indices.join(", ")}]`;
  }
}

/** One line of a slice: its PLC index on the row axis, and its cells. */
export class GridRow {
  /** The row's PLC index, or `undefined` for the single row of a one-dimensional grid. */
  readonly index: number | undefined;
  readonly cells: readonly GridCell[];

  constructor(index: number | undefined, cells: readonly GridCell[]) {
    this.index = index;
    this.cells = cells;
  }
}

/** A 2D view of a grid: its title, its column indices and its rows. */
export class GridSlice {
  /** The leading indices this slice fixes, or none for a grid of one or two dimensions. */
  readonly leading: readonly number[];
  /** What the slice shows, such as `[1, -1..1, 3..4]`, or `undefined` when it is the whole grid. */
  readonly title: string | undefined;
  /** The PLC indices along the column axis. */
  readonly columns: readonly number[];
  readonly rows: readonly GridRow[];

  constructor(leading: readonly number[], title: string | undefined, columns: readonly number[], rows: readonly GridRow[]) {
    this.leading = leading;
    this.title = title;
    this.columns = columns;
    this.rows = rows;
  }

  /** Whether the rows carry their own PLC index, which a one-dimensional grid's single row does not. */
  get hasRowAxis(): boolean {
    return this.rows.some((row) => row.index !== undefined);
  }
}

/**
 * One array level laid out by the PLC's own indices: cells in row-major order and the 2D slices that show them.
 * Three or more dimensions become one slice per combination of the leading indices.
 */
export class ArrayGrid {
  /** Index range of each dimension, outermost first. */
  readonly bounds: readonly ArrayBounds[];
  /** The flat index of this grid's first cell within the whole array. */
  readonly base: number;
  /** Every cell, in row-major order. */
  readonly cells: readonly GridCell[];
  readonly slices: readonly GridSlice[];

  constructor(bounds: readonly ArrayBounds[], base = 0) {
    if (bounds.length === 0) {
      throw new RangeError("An array grid needs at least one dimension.");
    }

    this.bounds = bounds;
    this.base = base;
    const tuples = indexTuples(bounds);
    this.cells = tuples.map((indices, offset) => new GridCell(indices, offset, base + offset));
    this.slices = this.#slice();
  }

  /** Number of cells across all dimensions. */
  get length(): number {
    return this.cells.length;
  }

  /** The bounds as declared, such as `[-2..0, 1..3]`. */
  get declaration(): string {
    const ranges = this.bounds.map(rangeText);
    return `[${ranges.join(", ")}]`;
  }

  /** The element of `value` at the PLC `indices`, from a `PlcArray` or nested 0-based lists; `undefined` when absent. */
  elementAt(value: unknown, indices: readonly number[]): unknown {
    if (value instanceof PlcArray) {
      return value.at(...indices);
    }

    let item: unknown = value;
    for (const [dimension, index] of indices.entries()) {
      if (!isList(item)) {
        return undefined;
      }

      const lower = this.bounds[dimension]?.lower ?? 0;
      item = item[index - lower];
    }

    return item;
  }

  /** A whole value from `elements` in row-major order, shaped as the generated type: a `PlcArray` unless every lower bound is 0. */
  build(elements: readonly unknown[]): unknown {
    if (elements.length !== this.length) {
      throw new RangeError(`Expected ${String(this.length)} elements, got ${String(elements.length)}.`);
    }

    if (this.bounds.some(({ lower }) => lower !== 0)) {
      return new PlcArray(this.bounds, elements);
    }

    const sizes = this.bounds.map(sizeOf);
    return nest(elements, sizes);
  }

  #slice(): GridSlice[] {
    const columnBounds = this.bounds.at(-1);
    const columns = columnBounds === undefined ? [] : range(columnBounds);
    if (this.bounds.length === 1) {
      return [new GridSlice([], undefined, columns, [new GridRow(undefined, this.cells)])];
    }

    const columnCount = columns.length;
    const leadingBounds = this.bounds.slice(0, -2);
    const leadingTuples = leadingBounds.length === 0 ? [[]] : indexTuples(leadingBounds);
    const shownRanges = this.bounds.slice(-2).map(rangeText);

    return leadingTuples.map((leading, sliceNumber) => {
      const sliceCells = this.cells.slice(sliceNumber * this.#sliceSize, (sliceNumber + 1) * this.#sliceSize);
      const rows = chunk(sliceCells, columnCount).map((cells) => new GridRow(cells[0]?.indices.at(-2), cells));
      const title = leading.length === 0 ? undefined : `[${[...leading, ...shownRanges].join(", ")}]`;
      return new GridSlice(leading, title, columns, rows);
    });
  }

  get #sliceSize(): number {
    const shown = this.bounds.slice(-2);
    return shown.reduce((product, bounds) => product * sizeOf(bounds), 1);
  }
}

/** Every index tuple within `bounds`, in row-major order. */
function indexTuples(bounds: readonly ArrayBounds[]): number[][] {
  return bounds.reduce<number[][]>(
    (tuples, dimension) => tuples.flatMap((tuple) => range(dimension).map((index) => [...tuple, index])),
    [[]],
  );
}

function range({ lower, upper }: ArrayBounds): number[] {
  return Array.from({ length: upper - lower + 1 }, (_, step) => lower + step);
}

function sizeOf({ lower, upper }: ArrayBounds): number {
  return upper - lower + 1;
}

function rangeText({ lower, upper }: ArrayBounds): string {
  return `${String(lower)}..${String(upper)}`;
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const count = Math.ceil(items.length / size);
  return Array.from({ length: count }, (_, part) => items.slice(part * size, (part + 1) * size));
}

/** `flat` in row-major order as nested lists of the given sizes, outermost first. */
function nest(flat: readonly unknown[], sizes: readonly number[]): unknown[] {
  const [outer, ...inner] = sizes;
  if (outer === undefined || inner.length === 0) {
    return [...flat];
  }

  const step = flat.length / outer;
  return Array.from({ length: outer }, (_, row) => nest(flat.slice(row * step, (row + 1) * step), inner));
}

function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}
