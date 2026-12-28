import { accept, type Parsed, reject } from "../../shared/value-parser.ts";
import { briefQuoted } from "../../shared/brief-text.ts";
import { ArrayFill } from "./array-fill.ts";
import type { CellKind } from "./cell-kind.ts";

/** `STRING(n)` elements: the text in quotes, entry checked against n, with no check marks. */
export class StringCells implements CellKind<string> {
  /** Characters the element holds, the n of `STRING(n)`. */
  readonly maxLength: number;
  readonly fills: readonly ArrayFill<string>[] = [new ArrayFill("Fill empty", () => "")];

  constructor(maxLength: number) {
    this.maxLength = maxLength;
  }

  is(value: unknown): value is string {
    return typeof value === "string";
  }

  fromIndex(): string | undefined {
    return undefined;
  }

  text(value: string): string {
    return `"${value}"`;
  }

  brief(value: string): string {
    return briefQuoted(value, value.length);
  }

  parse(entry: string): Parsed<string> {
    if (entry.length > this.maxLength) {
      return reject(`Too long for STRING(${String(this.maxLength)}): len ${this.#lengthOf(entry)}`);
    }

    return accept(entry);
  }

  hint(entry: string): string {
    return `len ${this.#lengthOf(entry)}`;
  }

  #lengthOf(entry: string): string {
    return `${String(entry.length)} / ${String(this.maxLength)}`;
  }
}
