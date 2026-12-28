import { accept, outOfRange, type Parsed, reject } from "../shared/value-parser.ts";
import type { IntegerRange } from "./integer-range.ts";

/** A decimal integer literal, with optional sign and IEC `_` digit separators. */
const decimalLiteral = /^[+-]?[0-9](_?[0-9])*$/;

/** An IEC `16#` hex literal, with `_` digit separators. */
const hexLiteral = /^16#([0-9A-Fa-f](_?[0-9A-Fa-f])*)$/;

/** The inline error for text that is no integer literal. */
const syntaxError = "Enter a decimal integer or 16# hex.";

/** Hex digits per group in the byte view: 16 bits. */
const groupDigits = 4;

/** Integer literals of one range: free entry in decimal or `16#` hex read as `bigint`, and the `16#` hex byte view. */
export class IntegerLiteral {
  readonly #range: IntegerRange;

  constructor(range: IntegerRange) {
    this.#range = range;
  }

  /** The value `entry` stands for, checked against the range; `16#` hex is the storage bit pattern, so `16#FF` is `SINT` `-1`. */
  parse(entry: string): Parsed<bigint> {
    const text = entry.trim();
    if (decimalLiteral.test(text)) {
      return this.#checked(BigInt(text.replaceAll("_", "")));
    }

    const hex = hexLiteral.exec(text)?.[1];
    if (hex === undefined) {
      return reject(syntaxError);
    }

    const pattern = BigInt(`0x${hex.replaceAll("_", "")}`);
    if (pattern >= this.#range.patternCount) {
      return this.#outOfRange();
    }

    return this.#checked(this.#range.fromPattern(pattern));
  }

  /** The storage bit pattern of `value` in `16#` hex, padded to the width and grouped by 16 bits, such as `16#FFFF_FFFF`. */
  hex(value: bigint): string {
    const width = this.#range.bits / 4;
    const digits = this.#range.toPattern(value).toString(16).toUpperCase().padStart(width, "0");
    const groups: string[] = [];
    for (let end = digits.length; end > 0; end -= groupDigits) {
      groups.unshift(digits.slice(Math.max(0, end - groupDigits), end));
    }

    return `16#${groups.join("_")}`;
  }

  #checked(value: bigint): Parsed<bigint> {
    return this.#range.contains(value) ? accept(value) : this.#outOfRange();
  }

  #outOfRange(): Parsed<never> {
    return outOfRange(this.#range.min, this.#range.max);
  }
}
