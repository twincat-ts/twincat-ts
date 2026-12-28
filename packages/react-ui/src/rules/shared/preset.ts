import { briefOf } from "./brief-text.ts";
import type { ValueFormatter } from "./value-formatter.ts";

/** A one-click write value, such as `min` or `16#1234`. */
export class Preset<T> {
  /** The button text. */
  readonly label: string;
  /** The value the button writes. */
  readonly value: T;
  /** How the value reads beside the label; the formatter's brief text when left out. */
  readonly shown: string | undefined;

  constructor(label: string, value: T, shown?: string) {
    this.label = label;
    this.value = value;
    this.shown = shown;
  }

  /** The value as a menu states it beside the label, or `undefined` when the label already is that text. */
  detail(formatter: ValueFormatter<T>): string | undefined {
    const text = this.shown ?? briefOf(formatter, this.value);
    return text === this.label ? undefined : text;
  }

  /** The button's accessible name, such as `Write min (-128) to MAIN.ints.s8`; a long value is shortened. */
  writeName(path: string, formatter: ValueFormatter<T>): string {
    const text = briefOf(formatter, this.value);
    const named = text === this.label ? text : `${this.label} (${text})`;
    return `Write ${named} to ${path}`;
  }
}
