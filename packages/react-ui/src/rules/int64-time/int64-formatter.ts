import type { ValueFormatter } from "../shared/value-formatter.ts";
import { IntegerLiteral } from "../integers/integer-literal.ts";
import type { Int64Type } from "./int64-type.ts";

/** 64-bit values as every decimal digit of the `bigint`, a time type's IEC literal beside it, and the `16#` hex byte view. */
export class Int64Formatter implements ValueFormatter<bigint> {
  readonly #type: Int64Type;
  readonly #literal: IntegerLiteral;

  constructor(type: Int64Type) {
    this.#type = type;
    this.#literal = new IntegerLiteral(type.range);
  }

  /** The value in decimal, such as `9007199254740993`, followed by ` · LTIME#…` on a time type. */
  text(value: bigint): string {
    const decimal = String(value);
    const literal = this.#type.literal?.format(value);
    return literal === undefined ? decimal : `${decimal} · ${literal}`;
  }

  /** The bit pattern, such as `16#0020_0000_0000_0001`. */
  bytes(value: bigint): string {
    return this.#literal.hex(value);
  }
}
