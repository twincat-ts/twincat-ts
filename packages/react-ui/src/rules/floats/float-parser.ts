import { accept, outOfRange, type Parsed, reject, type ValueParser } from "../shared/value-parser.ts";
import { FloatFormatter } from "./float-formatter.ts";
import type { FloatWidth } from "./float-width.ts";

/** A decimal with an optional fraction and exponent, such as `-1.5e-3`. */
const decimalPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/** `Inf` or `Infinity` with an optional sign; the sign is the first group. */
const infinityPattern = /^([+-]?)inf(?:inity)?$/i;

const nanPattern = /^nan$/i;

/** Reads free entry for a `REAL` or `LREAL`: decimals, exponents, `-0`, `NaN`, `Inf` and `-Inf`. */
export class FloatParser implements ValueParser<number> {
  /** The finite range, such as `±3.4e38`. */
  readonly placeholder: string;
  readonly #width: FloatWidth;
  readonly #formatter: FloatFormatter;

  constructor(width: FloatWidth) {
    this.placeholder = width.bounds;
    this.#width = width;
    this.#formatter = new FloatFormatter(width);
  }

  /** The value `entry` stands for, as the format stores it, or the inline error. */
  parse(entry: string): Parsed<number> {
    const text = entry.trim();
    if (nanPattern.test(text)) {
      return accept(NaN);
    }

    const infinity = infinityPattern.exec(text);
    if (infinity !== null) {
      return accept(infinity[1] === "-" ? -Infinity : Infinity);
    }

    if (!decimalPattern.test(text)) {
      return reject(`Not a number for ${this.#width.name}. Enter a decimal, an exponent, -0, NaN, Inf or -Inf.`);
    }

    const stored = this.#width.stored(Number(text));
    if (!Number.isFinite(stored)) {
      const max = this.#formatter.text(this.#width.max);
      return outOfRange(`-${max}`, max);
    }

    return accept(stored);
  }

  /** The value the entry stores, such as `Stores 0.12345679`, when the format cannot hold it as typed. */
  hint(entry: string): string | undefined {
    const parsed = this.parse(entry);
    if (!parsed.ok || !Number.isFinite(parsed.value) || this.#width.shortest(parsed.value) === Number(entry)) {
      return undefined;
    }

    return `Stores ${this.#formatter.text(parsed.value)}`;
  }
}
