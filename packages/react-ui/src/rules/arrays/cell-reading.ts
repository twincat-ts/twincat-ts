import type { CellAddress } from "./cell-address.ts";

/** What a cell shows when its element is absent from the value, which only a malformed value causes. */
const absentText = "?";

/** One cell's element as the grid shows it: its text and, for a numeric array, whether it holds its flat index. */
export class CellReading {
  readonly address: CellAddress;
  /** The element as the cell prints it, such as `4` or `"abc"`. */
  readonly text: string;
  /** Whether the element equals its flat index, or `undefined` when the array shows no check marks. */
  readonly matches: boolean | undefined;

  constructor(address: CellAddress, text: string | undefined, matches: boolean | undefined) {
    this.address = address;
    this.text = text ?? absentText;
    this.matches = matches;
  }

  /** `✓`, `✗`, or `undefined` when the array shows no check marks. */
  get mark(): string | undefined {
    if (this.matches === undefined) {
      return undefined;
    }

    return this.matches ? "✓" : "✗";
  }

  /** The cell's accessible name, such as `Element [-1, 2]: 4, matches flat index`. */
  get name(): string {
    const element = `Element ${this.address.label}: ${this.text}`;
    if (this.matches === undefined) {
      return element;
    }

    const check = this.matches ? "matches flat index" : `does not match flat index ${String(this.address.flatIndex)}`;
    return `${element}, ${check}`;
  }
}
