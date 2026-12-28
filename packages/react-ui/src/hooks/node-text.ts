import type { LiveReading } from "../rules/shared/live-reading.ts";
import { mismatchText, noValueText, RowState } from "../rules/shared/row-state.ts";
import type { ValueFormatter } from "../rules/shared/value-formatter.ts";

/** What a node's value area says at one moment: a message in the value's place, or the value's text and byte view. */
export class NodeText<T> {
  readonly #reading: LiveReading<T>;
  readonly #formatter: ValueFormatter<T> | undefined;

  /** The text of `reading`; a view that draws the value itself passes no `formatter`. */
  constructor(reading: LiveReading<T>, formatter?: ValueFormatter<T>) {
    this.#reading = reading;
    this.#formatter = formatter;
  }

  /** The mismatch, Unreadable or `No value yet` text in the value's place; `undefined` while a value shows. */
  get message(): string | undefined {
    if (this.#reading.state === RowState.mismatch) {
      return mismatchText;
    }

    const unreadable = this.#reading.status.unreadable;
    if (unreadable !== undefined) {
      return unreadable.text;
    }

    return this.#reading.shown === undefined ? noValueText : undefined;
  }

  /** The value as the row shows it; `undefined` while `message` shows or with no formatter. */
  get text(): string | undefined {
    const shown = this.#reading.shown;
    return shown === undefined ? undefined : this.#formatter?.text(shown);
  }

  /** The byte view beside the value; `undefined` while `message` shows or when the family has none. */
  get bytes(): string | undefined {
    const shown = this.#reading.shown;
    return shown === undefined ? undefined : this.#formatter?.bytes?.(shown);
  }

  /** Whether the row is Stale, so a view marks the shown value as old. */
  get stale(): boolean {
    return this.#reading.state === RowState.stale;
  }

  /** The stale value's arrival time as local `hh:mm:ss.mmm`; `undefined` in every other state. */
  get asOf(): string | undefined {
    return this.stale ? this.#reading.status.asOf : undefined;
  }
}
