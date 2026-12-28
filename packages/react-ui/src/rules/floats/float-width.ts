import type { TypeTable } from "../shared/type-table.ts";

/** Most significant digits a `REAL` needs to read back exactly. */
const realDigits = 9;

/** One IEEE 754 binary format of a PLC float: `REAL` in 32 bits or `LREAL` in 64. */
export class FloatWidth {
  /** `REAL`, IEEE single precision. */
  static readonly real = new FloatWidth("REAL", 32, 3.4028234663852886e38, 2 ** -149, "±3.4e38");
  /** `LREAL`, IEEE double precision. */
  static readonly lreal = new FloatWidth("LREAL", 64, Number.MAX_VALUE, Number.MIN_VALUE, "±1.79e308");
  /** The PLC type name, `REAL` or `LREAL`. */
  readonly name: string;
  /** Number of bits in the IEEE encoding. */
  readonly bits: 32 | 64;
  /** Largest finite value. */
  readonly max: number;
  /** Smallest positive subnormal value. */
  readonly smallestSubnormal: number;
  /** The finite range, rounded inward to read at a glance. */
  readonly bounds: string;

  private constructor(name: string, bits: 32 | 64, max: number, smallestSubnormal: number, bounds: string) {
    this.name = name;
    this.bits = bits;
    this.max = max;
    this.smallestSubnormal = smallestSubnormal;
    this.bounds = bounds;
  }

  /** The format of the PLC type `typeName`, following an alias to its base; `undefined` for any other type. */
  static of(typeName: string, types: TypeTable): FloatWidth | undefined {
    const name = types.baseOf(typeName) ?? typeName;
    return [FloatWidth.real, FloatWidth.lreal].find((width) => width.name === name);
  }

  /** `value` as this format holds it: rounded to single precision for `REAL`. */
  stored(value: number): number {
    return this.bits === 32 ? Math.fround(value) : value;
  }

  /** The shortest decimal that reads back as `value` in this format, such as `0.1` for the `REAL` nearest 0.1. */
  shortest(value: number): number {
    const stored = this.stored(value);
    if (this.bits === 64 || !Number.isFinite(stored)) {
      return stored;
    }

    for (let digits = 1; digits < realDigits; digits++) {
      const candidate = Number(stored.toPrecision(digits));
      if (Math.fround(candidate) === stored) {
        return candidate;
      }
    }

    return Number(stored.toPrecision(realDigits));
  }

  /** The raw IEEE bits of `value` in `16#` hex, grouped by 16 bits, such as `16#7F80_0000`. */
  hex(value: number): string {
    const view = new DataView(new ArrayBuffer(8));
    if (this.bits === 32) {
      view.setFloat32(0, value);
    } else {
      view.setFloat64(0, value);
    }

    const word = this.bits === 32 ? BigInt(view.getUint32(0)) : view.getBigUint64(0);
    const digits = word.toString(16).toUpperCase().padStart(this.bits / 4, "0");
    const groups = digits.match(/.{4}/g) ?? [];
    return `16#${groups.join("_")}`;
  }
}
