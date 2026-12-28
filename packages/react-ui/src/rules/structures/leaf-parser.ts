import { accept, outOfRange, type Parsed, reject, type ValueParser } from "../shared/value-parser.ts";
import { LeafFamily, type LeafType } from "./leaf-type.ts";

const decimalPattern = /^[+-]?\d+$/;
const hexPattern = /^16#([0-9a-f_]+)$/i;
const floatPattern = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

/** How a tree leaf's draft field or free entry reads, by its PLC type: range, length and member checks, never sending. */
export class LeafParser implements ValueParser<unknown> {
  readonly type: LeafType;

  constructor(type: LeafType) {
    this.type = type;
  }

  parse(entry: string): Parsed<unknown> {
    const trimmed = entry.trim();
    switch (this.type.family) {
      case LeafFamily.boolean:
        return booleanOf(trimmed);
      case LeafFamily.integer:
        return this.#integer(trimmed, false);
      case LeafFamily.bigInteger:
        return this.#integer(trimmed, true);
      case LeafFamily.float:
        return floatOf(trimmed);
      case LeafFamily.text:
        return this.#text(entry);
      case LeafFamily.enumeration:
        return this.#enumeration(trimmed);
      case LeafFamily.address:
      case LeafFamily.reference:
      case LeafFamily.other:
        return reject(`${this.type.name} is read-only.`);
    }
  }

  /** The typed length against `n` for a `STRING(n)`, such as `len 12 / 80`. */
  hint(entry: string): string | undefined {
    const maxLength = this.type.maxLength;
    if (maxLength === undefined) {
      return undefined;
    }

    return `len ${String(entry.length)} / ${String(maxLength)}`;
  }

  #integer(entry: string, asBigint: boolean): Parsed<unknown> {
    const parsed = integerOf(entry);
    if (parsed === undefined) {
      return reject(`Not an integer: enter decimal or 16# hex for ${this.type.name}.`);
    }

    const range = this.type.range;
    if (range !== undefined && (parsed < range.min || parsed > range.max)) {
      return outOfRange(range.min, range.max);
    }

    return accept(asBigint ? parsed : Number(parsed));
  }

  #text(entry: string): Parsed<unknown> {
    const maxLength = this.type.maxLength;
    if (maxLength !== undefined && entry.length > maxLength) {
      return reject(`Too long for ${this.type.name}: ${String(entry.length)} / ${String(maxLength)}`);
    }

    return accept(entry);
  }

  #enumeration(entry: string): Parsed<unknown> {
    const member = this.type.members.get(entry);
    if (member !== undefined) {
      return accept(member);
    }

    return this.#integer(entry, this.type.holdsBigint);
  }
}

function booleanOf(entry: string): Parsed<boolean> {
  const word = entry.toUpperCase();
  if (word === "TRUE" || word === "1") {
    return accept(true);
  }

  if (word === "FALSE" || word === "0") {
    return accept(false);
  }

  return reject("Enter TRUE or FALSE.");
}

function floatOf(entry: string): Parsed<number> {
  const word = entry.toLowerCase();
  if (word === "nan") {
    return accept(Number.NaN);
  }

  if (word === "inf" || word === "+inf") {
    return accept(Number.POSITIVE_INFINITY);
  }

  if (word === "-inf") {
    return accept(Number.NEGATIVE_INFINITY);
  }

  if (!floatPattern.test(entry)) {
    return reject("Not a number: enter a decimal, an exponent, NaN, Inf or -Inf.");
  }

  return accept(Number(entry));
}

/** The integer `entry` spells in decimal or `16#` hex, or `undefined` when it spells none. */
function integerOf(entry: string): bigint | undefined {
  if (decimalPattern.test(entry)) {
    return BigInt(entry);
  }

  const hex = hexPattern.exec(entry)?.[1]?.replaceAll("_", "");
  if (hex === undefined || hex === "") {
    return undefined;
  }

  return BigInt(`0x${hex}`);
}
