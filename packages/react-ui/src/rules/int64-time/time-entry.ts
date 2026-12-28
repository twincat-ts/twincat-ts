import { IntegerLiteral } from "../integers/integer-literal.ts";
import type { IntegerRange } from "../integers/integer-range.ts";
import { accept, outOfRange, type Parsed, reject } from "../shared/value-parser.ts";
import type { TimeLiteral } from "./time-literal.ts";

/** Text that spells a count: a signed decimal, or anything with the `16#` hex prefix. */
const countPattern = /^(?:[+-]?\d[\d_]*$|16#)/;

/** Free entry for one time type: its IEC literal, or its stored count in decimal or `16#` hex. */
export class TimeEntry {
  readonly #range: IntegerRange;
  readonly #literal: TimeLiteral;
  readonly #count: IntegerLiteral;

  constructor(range: IntegerRange, literal: TimeLiteral) {
    this.#range = range;
    this.#literal = literal;
    this.#count = new IntegerLiteral(range);
  }

  /** The stored count `entry` stands for, or the inline error. */
  parse(entry: string): Parsed<bigint> {
    const text = entry.trim();
    if (countPattern.test(text)) {
      return this.#count.parse(text);
    }

    const count = this.#literal.parse(text);
    if (count === undefined) {
      return reject(`Enter ${this.#literal.form}, or a count of ${this.#literal.unit}.`);
    }

    if (!this.#range.contains(count)) {
      return outOfRange(this.#literal.format(this.#range.min), this.#literal.format(this.#range.max));
    }

    return accept(count);
  }
}
