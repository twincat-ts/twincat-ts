/** Joins the parts of a byte view, such as `len 11 / 80 · non-ASCII 6`; a line breaks only here. */
export const bytePartSeparator = " · ";

/** How a family of PLC values displays, such as integers in decimal and `16#` hex; one class per family implements it. */
export interface ValueFormatter<T> {
  /** The value as the row shows it, such as `-128`. */
  text(value: T): string;
  /** The byte view beside it, such as `16#80`, or `undefined` when the family shows none. */
  bytes?(value: T): string | undefined;
  /** The value as accessible names and write feedback show it, shortened when long; `text` shortened by default. */
  brief?(value: T): string;
}
