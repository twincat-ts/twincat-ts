import { accept, type Parsed, reject, type ValueParser } from "../shared/value-parser.ts";
import type { StringType } from "./string-type.ts";

/** Reads free entry for a PLC string: the text as typed, blocked when it is longer than `n`, never cut. */
export class StringParser implements ValueParser<string> {
  /** How much text fits, such as `Up to 80 characters`. */
  readonly placeholder: string;
  readonly #type: StringType;

  constructor(type: StringType) {
    this.placeholder = `Up to ${type.capacity}`;
    this.#type = type;
  }

  /** The text itself, or the inline error when it does not fit or holds a zero character. */
  parse(entry: string): Parsed<string> {
    if (entry.includes("\0")) {
      return reject("A PLC string cannot hold a zero character.");
    }

    if (!this.#type.fits(entry)) {
      return reject(`Too long: typed ${this.#type.fill(entry)}`);
    }

    return accept(entry);
  }

  /** The typed length against `n`, such as `Typed 12 / 80`, once something is typed. */
  hint(entry: string): string | undefined {
    return entry === "" ? undefined : `Typed ${this.#type.fill(entry)}`;
  }
}
