import type { ValueFormatter } from "@twincat-ts/react-ui";

/** Shows a value by the `16#` byte view of another formatter. */
export class HexFormatter<T> implements ValueFormatter<T> {
  readonly #formatter: ValueFormatter<T>;

  constructor(formatter: ValueFormatter<T>) {
    this.#formatter = formatter;
  }

  text(value: T): string {
    return this.#formatter.bytes?.(value) ?? this.#formatter.text(value);
  }
}
