import { IntegerRange } from "../integers/integer-range.ts";
import { integerRangeOf, IntegerTypes } from "../integers/integer-types.ts";
import type { TypeTable } from "../shared/type-table.ts";
import { DateLiteral, DateTimeLiteral, DurationLiteral, type TimeLiteral, TimeOfDayLiteral } from "./time-literal.ts";

/** Storage width of every 64-bit type. */
const bits = 64;

/** [ns] Latest `LTOD`, `LTOD#23:59:59.999999999`. */
const lastTimeOfDay = 86_400_000_000_000n - 1n;

/** [ns] Latest `LDATE`, `LDATE#2554-07-21`: the last midnight a 64-bit nanosecond count reaches. */
const lastDate = 213_503n * 86_400_000_000_000n;

/** A 64-bit PLC type: its range, and the IEC literal a time type also reads as. */
export class Int64Type {
  readonly range: IntegerRange;
  /** How the value reads as an IEC time literal; `undefined` for a plain integer type. */
  readonly literal: TimeLiteral | undefined;

  constructor(range: IntegerRange, literal?: TimeLiteral) {
    this.range = range;
    this.literal = literal;
  }
}

/** The 64-bit elementary types, keyed by their IEC short names. */
export const Int64Types = {
  LINT: new Int64Type(IntegerTypes.LINT),
  ULINT: new Int64Type(IntegerTypes.ULINT),
  LWORD: new Int64Type(IntegerTypes.LWORD),
  LTIME: new Int64Type(IntegerRange.unsignedOf("LTIME", bits), new DurationLiteral()),
  LDATE: new Int64Type(new IntegerRange("LDATE", 0n, lastDate, bits, false), new DateLiteral()),
  LDT: new Int64Type(IntegerRange.unsignedOf("LDT", bits), new DateTimeLiteral()),
  LTOD: new Int64Type(new IntegerRange("LTOD", 0n, lastTimeOfDay, bits, false), new TimeOfDayLiteral()),
} as const;

/** The 64-bit elementary types by every name `meta.type.name` spells them with; the `.tmc` spells `LDT` and `LTOD` in full. */
const elementary: Readonly<Partial<Record<string, Int64Type>>> = {
  ...Int64Types,
  LDATE_AND_TIME: Int64Types.LDT,
  LTIME_OF_DAY: Int64Types.LTOD,
};

/** The 64-bit type `typeName` names, an elementary one or an alias or subrange of a 64-bit integer; `undefined` for any other type. */
export function int64TypeOf(typeName: string, types: TypeTable): Int64Type | undefined {
  const own = elementary[typeName];
  if (own !== undefined) {
    return own;
  }

  const range = integerRangeOf(typeName, types);
  return range?.bits === bits ? new Int64Type(range) : undefined;
}
