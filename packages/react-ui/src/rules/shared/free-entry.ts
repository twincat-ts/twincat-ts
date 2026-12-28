import { briefOf } from "./brief-text.ts";
import type { ValueFormatter } from "./value-formatter.ts";
import type { Parsed, ValueParser } from "./value-parser.ts";

/** Why the free-entry `Write` button is off before anything is typed. */
const emptyReason = "Enter a value first.";

/** The free-entry input's text checked against its parser: the value to write, the inline error, and the hint. */
export class FreeEntry<T> {
  /** The text in the input. */
  readonly text: string;
  readonly #parsed: Parsed<T>;
  readonly #hint: string | undefined;

  constructor(text: string, parser: ValueParser<T>) {
    this.text = text;
    this.#parsed = parser.parse(text);
    this.#hint = parser.hint?.(text);
  }

  /** The value to write, or `undefined` while the text does not parse. */
  get value(): T | undefined {
    return this.#parsed.ok ? this.#parsed.value : undefined;
  }

  /** The inline error under the input; an empty input shows none. */
  get error(): string | undefined {
    if (this.#parsed.ok || this.text === "") {
      return undefined;
    }

    return this.#parsed.error;
  }

  /** The parser's line under the input, such as `len 12 / 80`. */
  get hint(): string | undefined {
    return this.#hint;
  }

  /** Why the `Write` button is off, or `undefined` when the text parses. */
  get blockedReason(): string | undefined {
    if (this.#parsed.ok) {
      return undefined;
    }

    return this.text === "" ? emptyReason : this.#parsed.error;
  }

  /** The `Write` button's accessible name, such as `Write -128 to MAIN.ints.s8`; a long value is shortened. */
  writeName(path: string, formatter: ValueFormatter<T>): string {
    if (!this.#parsed.ok) {
      return `Write to ${path}`;
    }

    return `Write ${briefOf(formatter, this.#parsed.value)} to ${path}`;
  }
}
