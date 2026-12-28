import { accept, type Parsed, type ValueParser } from "../shared/value-parser.ts";
import type { Time32Type } from "./time32-type.ts";
import { TimeEntry } from "./time-entry.ts";

/** Free entry for 32-bit time types: the IEC literal such as `T#1s`, or the stored count, written as `number`. */
export class Time32Parser implements ValueParser<number> {
  readonly placeholder: string;
  readonly #entry: TimeEntry;

  constructor(type: Time32Type) {
    this.placeholder = type.literal.form;
    this.#entry = new TimeEntry(type.range, type.literal);
  }

  /** The stored count `entry` stands for, or the inline error. */
  parse(entry: string): Parsed<number> {
    const parsed = this.#entry.parse(entry);
    return parsed.ok ? accept(Number(parsed.value)) : parsed;
  }
}
