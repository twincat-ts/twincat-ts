import type { ValueFormatter } from "../../shared/value-formatter.ts";
import type { ValueParser } from "../../shared/value-parser.ts";
import type { ArrayFill } from "./array-fill.ts";

/** How the elements of one family display in a grid cell, read free entry, and fill a whole array. */
export interface CellKind<E> extends ValueFormatter<E>, ValueParser<E> {
  /** The whole-array writes the grid offers, such as `Fill flat index` and `Fill zero`. */
  readonly fills: readonly ArrayFill<E>[];
  /** Whether `value` is an element of this family. */
  is(value: unknown): value is E;
  /** The element that holds flat index `index`, or `undefined` when the family shows no check marks. */
  fromIndex(index: number): E | undefined;
}
