import { briefQuoted } from "../shared/brief-text.ts";
import { bytePartSeparator, type ValueFormatter } from "../shared/value-formatter.ts";
import { StringType } from "./string-type.ts";

/** Shows a PLC string in quotes, with its length against `n` and a count of characters above 127. */
export class StringFormatter implements ValueFormatter<string> {
  readonly #type: StringType;

  constructor(type: StringType) {
    this.#type = type;
  }

  /** The text in quotes, so leading and trailing spaces show; the empty string reads `""`. */
  text(value: string): string {
    return `"${value}"`;
  }

  /** The text in quotes, cut to its first characters plus `(len n)` when long. */
  brief(value: string): string {
    return briefQuoted(value, this.#type.measure(value));
  }

  /** The length against `n`, such as `len 12 / 80`, then `non-ASCII 3` when characters above 127 are present. */
  bytes(value: string): string {
    const size = this.#type.size(value);
    const nonAscii = StringType.nonAscii(value);
    return nonAscii > 0 ? [size, `non-ASCII ${String(nonAscii)}`].join(bytePartSeparator) : size;
  }
}
