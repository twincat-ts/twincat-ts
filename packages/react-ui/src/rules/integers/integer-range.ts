/** The powers of two that bound the 64-bit types, whose digits are too long to take in. */
const longPowers = [63, 64];

/** The values one PLC integer type holds: its name, its bounds, and the storage width its bit pattern uses. */
export class IntegerRange {
  /** The type's name, such as `INT`, `T_Percent` or `USINT (1..6)`. */
  readonly name: string;
  /** The smallest value the type holds. */
  readonly min: bigint;
  /** The largest value the type holds. */
  readonly max: bigint;
  /** Width of the type's storage in bits. */
  readonly bits: number;
  /** Whether the storage is two's complement, as for `SINT`…`LINT`. */
  readonly signed: boolean;

  constructor(name: string, min: bigint, max: bigint, bits: number, signed: boolean) {
    this.name = name;
    this.min = min;
    this.max = max;
    this.bits = bits;
    this.signed = signed;
  }

  /** The full two's-complement range of a `bits`-wide signed type, such as `INT`. */
  static signedOf(name: string, bits: number): IntegerRange {
    const half = 1n << BigInt(bits - 1);
    return new IntegerRange(name, -half, half - 1n, bits, true);
  }

  /** The full range of a `bits`-wide unsigned type, such as `WORD`. */
  static unsignedOf(name: string, bits: number): IntegerRange {
    const max = (1n << BigInt(bits)) - 1n;
    return new IntegerRange(name, 0n, max, bits, false);
  }

  /** The same storage limited to `min..max` and named `name`, as a subrange of this type is. */
  limited(name: string, min: bigint, max: bigint): IntegerRange {
    return new IntegerRange(name, min, max, this.bits, this.signed);
  }

  /** The same type and bounds under the name `name`, as an alias of this type is. */
  renamed(name: string): IntegerRange {
    return new IntegerRange(name, this.min, this.max, this.bits, this.signed);
  }

  /** The bounds as short text, such as `-128..127`, or `0..2^64-1` where the digits run long. */
  get bounds(): string {
    return `${shortBound(this.min)}..${shortBound(this.max)}`;
  }

  /** The number of distinct bit patterns the storage holds, `2^bits`. */
  get patternCount(): bigint {
    return 1n << BigInt(this.bits);
  }

  /** Whether `value` lies within the bounds. */
  contains(value: bigint): boolean {
    return value >= this.min && value <= this.max;
  }

  /** The storage bit pattern of `value` as a non-negative number, such as `0xFF` for `SINT` `-1`. */
  toPattern(value: bigint): bigint {
    return value < 0n ? value + this.patternCount : value;
  }

  /** The value a storage bit pattern below `patternCount` stands for, reading the top bit as the sign when signed. */
  fromPattern(pattern: bigint): bigint {
    const negative = this.signed && pattern >= this.patternCount >> 1n;
    return negative ? pattern - this.patternCount : pattern;
  }
}

/** `value` in decimal, or as `2^n` with its sign and offset when it bounds a 64-bit type. */
function shortBound(value: bigint): string {
  for (const power of longPowers) {
    const size = 1n << BigInt(power);
    if (value === size - 1n) {
      return `2^${String(power)}-1`;
    }

    if (value === -size) {
      return `-2^${String(power)}`;
    }
  }

  return String(value);
}
