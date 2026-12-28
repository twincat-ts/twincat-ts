import { accept, type Parsed, reject } from "../../shared/value-parser.ts";
import { ArrayFill } from "./array-fill.ts";
import type { CellKind } from "./cell-kind.ts";

const decimalPattern = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** Named special values, as the cells print them and free entry accepts them. */
const specials: readonly { readonly text: string; readonly value: number }[] = [
  { text: "NaN", value: Number.NaN },
  { text: "+Inf", value: Number.POSITIVE_INFINITY },
  { text: "Inf", value: Number.POSITIVE_INFINITY },
  { text: "-Inf", value: Number.NEGATIVE_INFINITY },
];

/** `LREAL` elements: the shortest round-trip decimal, with `-0`, `NaN`, `+Inf` and `-Inf` spelled out. */
export class FloatCells implements CellKind<number> {
  /** `LREAL` elements, and aliases of it. */
  static readonly lreal = new FloatCells();
  readonly fills: readonly ArrayFill<number>[] = [
    new ArrayFill("Fill flat index", (flatIndex) => flatIndex),
    new ArrayFill("Fill zero", () => 0),
  ];

  is(value: unknown): value is number {
    return typeof value === "number";
  }

  fromIndex(index: number): number {
    return index;
  }

  text(value: number): string {
    if (Object.is(value, -0)) {
      return "-0";
    }

    if (Number.isNaN(value)) {
      return "NaN";
    }

    if (!Number.isFinite(value)) {
      return value > 0 ? "+Inf" : "-Inf";
    }

    return String(value);
  }

  parse(entry: string): Parsed<number> {
    const trimmed = entry.trim();
    const special = specials.find(({ text }) => text.toLowerCase() === trimmed.toLowerCase());
    if (special !== undefined) {
      return accept(special.value);
    }

    if (!decimalPattern.test(trimmed)) {
      return reject("Not a number: enter a decimal, an exponent, NaN, Inf or -Inf.");
    }

    return accept(Number(trimmed));
  }
}
