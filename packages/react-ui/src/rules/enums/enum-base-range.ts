/** Width of the integer types that travel as `bigint`. */
const wideBits = 64;

/** The values an enum's base integer type holds, as `bigint` so 64-bit bounds stay exact. */
export class EnumBaseRange {
  /** The PLC type name, such as `SINT`. */
  readonly name: string;
  /** Number of bits the type takes. */
  readonly bits: number;
  readonly min: bigint;
  readonly max: bigint;

  private constructor(name: string, bits: number, signed: boolean) {
    const span = 2n ** BigInt(bits);
    this.name = name;
    this.bits = bits;
    this.min = signed ? -span / 2n : 0n;
    this.max = signed ? span / 2n - 1n : span - 1n;
  }

  /** Every integer type an enum can use as its base. */
  static readonly all: readonly EnumBaseRange[] = [
    new EnumBaseRange("SINT", 8, true),
    new EnumBaseRange("USINT", 8, false),
    new EnumBaseRange("BYTE", 8, false),
    new EnumBaseRange("INT", 16, true),
    new EnumBaseRange("UINT", 16, false),
    new EnumBaseRange("WORD", 16, false),
    new EnumBaseRange("DINT", 32, true),
    new EnumBaseRange("UDINT", 32, false),
    new EnumBaseRange("DWORD", 32, false),
    new EnumBaseRange("LINT", 64, true),
    new EnumBaseRange("ULINT", 64, false),
    new EnumBaseRange("LWORD", 64, false),
  ];

  /** The range of the integer type `name`, or `undefined` for a name that is no integer type. */
  static of(name: string): EnumBaseRange | undefined {
    return EnumBaseRange.all.find((range) => range.name === name);
  }

  /** Whether values of the type travel as `bigint` rather than `number`. */
  get wide(): boolean {
    return this.bits === wideBits;
  }

  /** Whether `value` lies within the bounds. */
  contains(value: bigint): boolean {
    return value >= this.min && value <= this.max;
  }
}
