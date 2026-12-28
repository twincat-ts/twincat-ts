import type { ValueFormatter } from "../shared/value-formatter.ts";
import type { EnumType, EnumValue } from "./enum-type.ts";

/** Shows an enum value as its member name and number; an undeclared value passes through as `Undeclared (n)`. */
export class EnumFormatter implements ValueFormatter<EnumValue> {
  readonly #type: EnumType;

  constructor(type: EnumType) {
    this.#type = type;
  }

  /** The value as `Green (1)`, or `Undeclared (99)` for a value no member holds. */
  text(value: EnumValue): string {
    const name = this.#type.memberOf(value)?.name ?? "Undeclared";
    return `${name} (${String(value)})`;
  }
}
