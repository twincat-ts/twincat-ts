import { accept, type Parsed, reject, type ValueParser } from "../../rules/shared/value-parser.ts";
import type { ValueFormatter } from "../../rules/shared/value-formatter.ts";

/** What `smallParser` rejects with. */
export const tooLarge = "Out of range. Allowed: 0..100";

/** Prints a number as it is. */
export const decimal: ValueFormatter<number> = { text: (value) => String(value), bytes: (value) => `16#${value.toString(16)}` };

/** Reads whole numbers from 0 to 100. */
class SmallParser implements ValueParser<number> {
  parse(entry: string): Parsed<number> {
    const value = Number(entry);
    return entry === "" || value < 0 || value > 100 ? reject(tooLarge) : accept(value);
  }
}

/** A parser that rejects an empty entry and anything over 100. */
export const smallParser = new SmallParser();
