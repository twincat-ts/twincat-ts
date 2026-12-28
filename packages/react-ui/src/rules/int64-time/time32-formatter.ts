import { IntegerLiteral } from "../integers/integer-literal.ts";
import type { ValueFormatter } from "../shared/value-formatter.ts";
import type { Time32Type } from "./time32-type.ts";

/** 32-bit time values as their stored count, the IEC literal beside it, and the `16#` hex byte view. */
export class Time32Formatter implements ValueFormatter<number> {
  readonly #type: Time32Type;
  readonly #hex: IntegerLiteral;

  constructor(type: Time32Type) {
    this.#type = type;
    this.#hex = new IntegerLiteral(type.range);
  }

  /** The count followed by its literal, such as `86399999 · TOD#23:59:59.999`; a value that is no integer shows alone. */
  text(value: number): string {
    if (!Number.isInteger(value)) {
      return String(value);
    }

    return `${String(value)} · ${this.#type.literal.format(BigInt(value))}`;
  }

  /** The bit pattern, such as `16#FFFF_FFFF`; `undefined` for a value that is no integer. */
  bytes(value: number): string | undefined {
    if (!Number.isInteger(value)) {
      return undefined;
    }

    return this.#hex.hex(BigInt(value));
  }
}
