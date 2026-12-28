import { accept, outOfRange, type Parsed, reject } from "../../shared/value-parser.ts";
import { ArrayFill } from "./array-fill.ts";
import type { CellKind } from "./cell-kind.ts";

const decimalPattern = /^[+-]?\d+$/;
const hexPattern = /^16#[0-9a-f][0-9a-f_]*$/i;

/** Integer elements up to 32 bits: decimal text, decimal or `16#` entry, checked against the type's range. */
export class IntegerCells implements CellKind<number> {
  /** `INT` elements. */
  static readonly int = new IntegerCells("INT", -32_768, 32_767);
  /** `DINT` elements. */
  static readonly dint = new IntegerCells("DINT", -2_147_483_648, 2_147_483_647);
  /** `WORD` elements. */
  static readonly word = new IntegerCells("WORD", 0, 65_535);
  /** The PLC type name. */
  readonly typeName: string;
  /** Smallest value the type holds. */
  readonly min: number;
  /** Largest value the type holds. */
  readonly max: number;
  readonly fills: readonly ArrayFill<number>[] = [
    new ArrayFill("Fill flat index", (flatIndex) => flatIndex),
    new ArrayFill("Fill zero", () => 0),
  ];

  constructor(typeName: string, min: number, max: number) {
    this.typeName = typeName;
    this.min = min;
    this.max = max;
  }

  is(value: unknown): value is number {
    return typeof value === "number";
  }

  fromIndex(index: number): number {
    return index;
  }

  text(value: number): string {
    return String(value);
  }

  parse(entry: string): Parsed<number> {
    const value = readInteger(entry.trim());
    if (value === undefined) {
      return reject("Not an integer: enter decimal or 16# hex.");
    }

    if (value < this.min || value > this.max) {
      return outOfRange(this.min, this.max);
    }

    return accept(value);
  }
}

/** The integer `entry` spells in decimal or `16#` hex, or `undefined` when it spells none. */
function readInteger(entry: string): number | undefined {
  if (decimalPattern.test(entry)) {
    return Number(entry);
  }

  if (hexPattern.test(entry)) {
    const digits = entry.slice(3).replaceAll("_", "");
    return Number.parseInt(digits, 16);
  }

  return undefined;
}
