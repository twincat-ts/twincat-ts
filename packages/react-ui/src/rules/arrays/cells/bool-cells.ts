import { accept, type Parsed, reject } from "../../shared/value-parser.ts";
import { ArrayFill } from "./array-fill.ts";
import type { CellKind } from "./cell-kind.ts";

/** `BOOL` elements: `TRUE` or `FALSE`, with no check marks. */
export class BoolCells implements CellKind<boolean> {
  /** `BOOL` elements. */
  static readonly bool = new BoolCells();
  readonly fills: readonly ArrayFill<boolean>[] = [new ArrayFill("Fill FALSE", () => false)];

  is(value: unknown): value is boolean {
    return typeof value === "boolean";
  }

  fromIndex(): boolean | undefined {
    return undefined;
  }

  text(value: boolean): string {
    return value ? "TRUE" : "FALSE";
  }

  parse(entry: string): Parsed<boolean> {
    const word = entry.trim().toUpperCase();
    if (word === "TRUE" || word === "1") {
      return accept(true);
    }

    if (word === "FALSE" || word === "0") {
      return accept(false);
    }

    return reject("Not a BOOL: enter TRUE, FALSE, 1 or 0.");
  }
}
