import type { ValueFormatter } from "../shared/value-formatter.ts";
import { IntegerLiteral } from "./integer-literal.ts";
import type { IntegerRange } from "./integer-range.ts";

/** Integers up to 32 bits in decimal, with the storage bit pattern in `16#` hex as the byte view. */
export class IntegerFormatter implements ValueFormatter<number> {
  readonly #literal: IntegerLiteral;

  constructor(range: IntegerRange) {
    this.#literal = new IntegerLiteral(range);
  }

  /** The value in decimal, such as `-128`. */
  text(value: number): string {
    return String(value);
  }

  /** The bit pattern, such as `16#80` for `SINT` `-128`; `undefined` for a value that is no integer. */
  bytes(value: number): string | undefined {
    if (!Number.isInteger(value)) {
      return undefined;
    }

    return this.#literal.hex(BigInt(value));
  }
}
