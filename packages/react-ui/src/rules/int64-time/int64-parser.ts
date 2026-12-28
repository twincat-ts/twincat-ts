import { IntegerLiteral } from "../integers/integer-literal.ts";
import type { Parsed, ValueParser } from "../shared/value-parser.ts";
import type { Int64Type } from "./int64-type.ts";
import { TimeEntry } from "./time-entry.ts";

/** Free entry for 64-bit types: decimal, `16#` hex or a time type's IEC literal, read straight into `bigint`, never through `Number`, and range-checked. */
export class Int64Parser implements ValueParser<bigint> {
  readonly placeholder: string;
  readonly #entry: IntegerLiteral | TimeEntry;

  constructor(type: Int64Type) {
    this.placeholder = type.literal?.form ?? type.range.bounds;
    this.#entry = type.literal === undefined ? new IntegerLiteral(type.range) : new TimeEntry(type.range, type.literal);
  }

  /** The value `entry` stands for, or the inline error such as `Out of range. Allowed: 0..18446744073709551615`. */
  parse(entry: string): Parsed<bigint> {
    return this.#entry.parse(entry);
  }
}
