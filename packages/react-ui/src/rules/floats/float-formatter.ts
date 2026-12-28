import type { ValueFormatter } from "../shared/value-formatter.ts";
import type { FloatWidth } from "./float-width.ts";

/** Shows a `REAL` or `LREAL` as its shortest round-trip decimal, with its raw IEEE bits as the byte view. */
export class FloatFormatter implements ValueFormatter<number> {
  readonly #width: FloatWidth;

  constructor(width: FloatWidth) {
    this.#width = width;
  }

  /** The value as decimal text; special values read `-0`, `NaN`, `+Inf` and `-Inf`. */
  text(value: number): string {
    if (Number.isNaN(value)) {
      return "NaN";
    }

    if (value === Infinity) {
      return "+Inf";
    }

    if (value === -Infinity) {
      return "-Inf";
    }

    if (value === 0) {
      return Object.is(value, -0) ? "-0" : "0";
    }

    return String(this.#width.shortest(value));
  }

  /** The IEEE bits in `16#` hex, 32 bits for `REAL` and 64 for `LREAL`. */
  bytes(value: number): string {
    return this.#width.hex(value);
  }
}
