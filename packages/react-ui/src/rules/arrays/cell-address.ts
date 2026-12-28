import type { GridCell } from "./array-grid.ts";

/** One element of an array, through its outer cell and, for an array of arrays, its inner cell. */
export class CellAddress {
  readonly outer: GridCell;
  /** The cell within the element array, or `undefined` for a flat array. */
  readonly inner: GridCell | undefined;

  constructor(outer: GridCell, inner: GridCell | undefined) {
    this.outer = outer;
    this.inner = inner;
  }

  /** The element's row-major position within the whole array, which a numeric cell is checked against. */
  get flatIndex(): number {
    return (this.inner ?? this.outer).flatIndex;
  }

  /** The PLC indices as structured text writes them, such as `[-1, 2]` or `[0][3]`. */
  get label(): string {
    return this.outer.label + (this.inner?.label ?? "");
  }
}
