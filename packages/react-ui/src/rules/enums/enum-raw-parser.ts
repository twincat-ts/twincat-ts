import { accept, outOfRange, type Parsed, reject, type ValueParser } from "../shared/value-parser.ts";
import { EnumFormatter } from "./enum-formatter.ts";
import type { EnumType, EnumValue } from "./enum-type.ts";

/** A signed decimal integer. */
const decimalPattern = /^[+-]?\d+$/;

/** An IEC hex literal such as `16#FF` or `16#12_34`; the digits are the first group. */
const hexPattern = /^16#([0-9a-f]+(?:_[0-9a-f]+)*)$/i;

/** Reads an enum's free entry: a member name, or any integer, declared or not, within the base type when it is known. */
export class EnumRawParser implements ValueParser<EnumValue> {
  readonly placeholder = "Name or number";
  readonly #type: EnumType;
  readonly #formatter: EnumFormatter;

  constructor(type: EnumType) {
    this.#type = type;
    this.#formatter = new EnumFormatter(type);
  }

  /** The value `entry` stands for, in the kind the tree carries, or the inline error. */
  parse(entry: string): Parsed<EnumValue> {
    const text = entry.trim();
    const member = this.#type.memberNamed(text);
    if (member !== undefined) {
      return accept(member.value);
    }

    const whole = readInteger(text);
    if (whole === undefined) {
      return reject("Enter a member name, a decimal or a 16# hex value.");
    }

    const range = this.#type.range;
    if (range !== undefined && !range.contains(whole)) {
      return outOfRange(range.min, range.max);
    }

    const value = this.#type.carried(whole);
    if (typeof value === "number" && !Number.isSafeInteger(value)) {
      return reject(`Too large for ${this.#type.name}, whose values travel as numbers.`);
    }

    return accept(value);
  }

  /** What a typed number writes, such as `Green (1)` or `Undeclared (99)`; a typed name already says it. */
  hint(entry: string): string | undefined {
    if (readInteger(entry.trim()) === undefined) {
      return undefined;
    }

    const parsed = this.parse(entry);
    return parsed.ok ? this.#formatter.text(parsed.value) : undefined;
  }
}

/** The integer `text` spells in decimal or `16#` hex, or `undefined` when it spells none. */
function readInteger(text: string): bigint | undefined {
  if (decimalPattern.test(text)) {
    return BigInt(text);
  }

  const digits = hexPattern.exec(text)?.[1];
  return digits === undefined ? undefined : BigInt(`0x${digits.replaceAll("_", "")}`);
}
