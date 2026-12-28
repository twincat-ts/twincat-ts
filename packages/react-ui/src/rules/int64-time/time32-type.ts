import { IntegerRange } from "../integers/integer-range.ts";
import { DateLiteral, DateTimeLiteral, DurationLiteral, type TimeLiteral, TimeOfDayLiteral } from "./time-literal.ts";
import { millisecond, second } from "./time-reading.ts";

/** Storage width of every 32-bit time type. */
const bits = 32;

/** [ms] Latest `TOD`, `TOD#23:59:59.999`. */
const lastTimeOfDay = 86_399_999n;

/** [s] Latest `DATE`, `D#2106-02-07`: the last midnight a 32-bit second count reaches. */
const lastDate = 4_294_944_000n;

/** A 32-bit PLC time type, which arrives as `number`: its range, and the IEC literal its value reads as. */
export class Time32Type {
  readonly range: IntegerRange;
  /** How the stored count reads as an IEC time literal. */
  readonly literal: TimeLiteral;

  constructor(range: IntegerRange, literal: TimeLiteral) {
    this.range = range;
    this.literal = literal;
  }
}

/** The 32-bit time types, keyed by their IEC short names: `TIME` and `TOD` count milliseconds, `DATE` and `DT` seconds since 1970. */
export const Time32Types = {
  TIME: new Time32Type(IntegerRange.unsignedOf("TIME", bits), new DurationLiteral("T", millisecond, "0ms")),
  TOD: new Time32Type(new IntegerRange("TOD", 0n, lastTimeOfDay, bits, false), new TimeOfDayLiteral("TOD", millisecond)),
  DATE: new Time32Type(new IntegerRange("DATE", 0n, lastDate, bits, false), new DateLiteral("D", second)),
  DT: new Time32Type(IntegerRange.unsignedOf("DT", bits), new DateTimeLiteral("DT", second)),
} as const;

/** The 32-bit time types by every name `meta.type.name` spells them with; the `.tmc` spells `TOD` and `DT` in full. */
const elementary: ReadonlyMap<string, Time32Type> = new Map([
  ...Object.entries(Time32Types),
  ["TIME_OF_DAY", Time32Types.TOD],
  ["DATE_AND_TIME", Time32Types.DT],
]);

/** The 32-bit time type `typeName` names; `undefined` for any other type. */
export function time32TypeOf(typeName: string): Time32Type | undefined {
  return elementary.get(typeName);
}
