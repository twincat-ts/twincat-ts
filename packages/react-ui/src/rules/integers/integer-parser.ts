import { accept, type Parsed, type ValueParser } from "../shared/value-parser.ts";
import { IntegerLiteral } from "./integer-literal.ts";
import type { IntegerRange } from "./integer-range.ts";

/** The widest type whose every value a `number` holds exactly. */
const maxNumberBits = 32;

/** Free entry for integers up to 32 bits: decimal or `16#` hex, range-checked, written as `number`. */
export class IntegerParser implements ValueParser<number> {
  /** The allowed range, such as `-128..127`. */
  readonly placeholder: string;
  readonly #literal: IntegerLiteral;

  constructor(range: IntegerRange) {
    if (range.bits > maxNumberBits) {
      throw new RangeError(`${range.name} is ${String(range.bits)} bits wide; 64-bit types are read as bigint.`);
    }

    this.placeholder = range.bounds;
    this.#literal = new IntegerLiteral(range);
  }

  /** The value `entry` stands for, or the inline error such as `Out of range. Allowed: -32768..32767`. */
  parse(entry: string): Parsed<number> {
    const parsed = this.#literal.parse(entry);
    return parsed.ok ? accept(Number(parsed.value)) : parsed;
  }
}
