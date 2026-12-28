import {
  bodyOf,
  day,
  dayMs,
  hour,
  microsecond,
  millisecond,
  minute,
  readClock,
  readDate,
  readDuration,
  second,
} from "./time-reading.ts";

/** How a time type's stored count reads as its IEC literal, and back. */
export interface TimeLiteral {
  /** The literal's form, such as `TOD#hh:mm:ss.fff`. */
  readonly form: string;
  /** What one stored count stands for: `s`, `ms` or `ns`. */
  readonly unit: string;
  /** The IEC literal of the stored `count`, such as `LTIME#1d2h3m4s5ms6us7ns`. */
  format(count: bigint): string;
  /** The stored count of the literal `entry`, whose prefix may be left out; `undefined` for any other text, or a time finer than the count. */
  parse(entry: string): bigint | undefined;
}

/** The unit name of each tick length in nanoseconds. */
const unitNames: ReadonlyMap<bigint, string> = new Map([
  [1n, "ns"],
  [millisecond, "ms"],
  [second, "s"],
]);

/** The other prefix IEC gives each literal, by the one it prints with. */
const otherPrefixes: Readonly<Record<string, string>> = {
  T: "TIME",
  LTIME: "LT",
  TOD: "TIME_OF_DAY",
  LTOD: "LTIME_OF_DAY",
  D: "DATE",
  LDATE: "LD",
  DT: "DATE_AND_TIME",
  LDT: "LDATE_AND_TIME",
};

/** The prefix and tick a literal prints with, and how typed text converts to its count. */
class Tick {
  readonly unit: string;
  readonly #length: bigint;
  readonly #prefixes: readonly string[];

  constructor(prefix: string, length: bigint) {
    this.unit = unitNames.get(length) ?? "";
    this.#length = length;
    this.#prefixes = [prefix, otherPrefixes[prefix] ?? prefix];
  }

  /** The count of what `read` makes of `entry` without its prefix; `undefined` when it reads nothing or falls between two counts. */
  count(entry: string, read: (body: string) => bigint | undefined): bigint | undefined {
    const body = bodyOf(entry, this.#prefixes);
    const nanoseconds = body === undefined ? undefined : read(body);
    if (nanoseconds === undefined || nanoseconds % this.#length !== 0n) {
      return undefined;
    }

    return nanoseconds / this.#length;
  }
}

/** A duration literal with every non-zero unit, such as `LTIME#1d2h3m4s5ms6us7ns` or `T#1s`. */
export class DurationLiteral implements TimeLiteral {
  readonly form: string;
  readonly unit: string;
  readonly #prefix: string;
  readonly #tick: bigint;
  readonly #entry: Tick;
  readonly #zero: string;

  /**
   * @param prefix The literal's type prefix.
   * @param tick [ns] What one stored count stands for.
   * @param zero The text of a zero duration.
   */
  constructor(prefix = "LTIME", tick = 1n, zero = "0ns") {
    this.#prefix = prefix;
    this.#tick = tick;
    this.#entry = new Tick(prefix, tick);
    this.unit = this.#entry.unit;
    this.form = `${prefix}#0d0h0m0s${zero}`;
    this.#zero = zero;
  }

  format(count: bigint): string {
    const units: [string, bigint][] = [
      ["d", day],
      ["h", hour],
      ["m", minute],
      ["s", second],
      ["ms", millisecond],
      ["us", microsecond],
      ["ns", 1n],
    ];
    let rest = count * this.#tick;
    let text = "";
    for (const [unit, size] of units) {
      const amount = rest / size;
      rest -= amount * size;
      if (amount !== 0n) {
        text += `${String(amount)}${unit}`;
      }
    }

    return `${this.#prefix}#${text === "" ? this.#zero : text}`;
  }

  parse(entry: string): bigint | undefined {
    return this.#entry.count(entry, readDuration);
  }
}

/** A time-of-day literal, such as `LTOD#23:59:59.999999999` or `TOD#12:00:00`. */
export class TimeOfDayLiteral implements TimeLiteral {
  readonly form: string;
  readonly unit: string;
  readonly #prefix: string;
  readonly #tick: bigint;
  readonly #entry: Tick;

  /**
   * @param prefix The literal's type prefix.
   * @param tick [ns] What one stored count stands for.
   */
  constructor(prefix = "LTOD", tick = 1n) {
    this.#prefix = prefix;
    this.#tick = tick;
    this.#entry = new Tick(prefix, tick);
    this.unit = this.#entry.unit;
    this.form = `${prefix}#hh:mm:ss.${tick === 1n ? "fffffffff" : "fff"}`;
  }

  format(count: bigint): string {
    const nanoseconds = count * this.#tick;
    const hours = nanoseconds / hour;
    const minutes = (nanoseconds % hour) / minute;
    const seconds = (nanoseconds % minute) / second;
    const clock = [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
    return `${this.#prefix}#${clock}${fraction(nanoseconds)}`;
  }

  parse(entry: string): bigint | undefined {
    return this.#entry.count(entry, readClock);
  }
}

/** A date literal of its day, such as `LDATE#2554-07-21` or `D#2106-02-07`. */
export class DateLiteral implements TimeLiteral {
  readonly form: string;
  readonly unit: string;
  readonly #prefix: string;
  readonly #tick: bigint;
  readonly #entry: Tick;

  /**
   * @param prefix The literal's type prefix.
   * @param tick [ns] What one stored count stands for.
   */
  constructor(prefix = "LDATE", tick = 1n) {
    this.#prefix = prefix;
    this.#tick = tick;
    this.#entry = new Tick(prefix, tick);
    this.unit = this.#entry.unit;
    this.form = `${prefix}#yyyy-mm-dd`;
  }

  format(count: bigint): string {
    const days = Number((count * this.#tick) / day);
    const iso = new Date(days * dayMs).toISOString();
    return `${this.#prefix}#${iso.slice(0, 10)}`;
  }

  parse(entry: string): bigint | undefined {
    return this.#entry.count(entry, readDate);
  }
}

/** A date-and-time literal, such as `LDT#2554-07-21-23:34:33.709551615` or `DT#2106-02-07-06:28:15`. */
export class DateTimeLiteral implements TimeLiteral {
  readonly form: string;
  readonly unit: string;
  readonly #prefix: string;
  readonly #tick: bigint;
  readonly #entry: Tick;

  /**
   * @param prefix The literal's type prefix.
   * @param tick [ns] What one stored count stands for.
   */
  constructor(prefix = "LDT", tick = 1n) {
    this.#prefix = prefix;
    this.#tick = tick;
    this.#entry = new Tick(prefix, tick);
    this.unit = this.#entry.unit;
    this.form = `${prefix}#yyyy-mm-dd-hh:mm:ss`;
  }

  format(count: bigint): string {
    const nanoseconds = count * this.#tick;
    const seconds = Number(nanoseconds / second);
    const iso = new Date(seconds * 1000).toISOString();
    return `${this.#prefix}#${iso.slice(0, 10)}-${iso.slice(11, 19)}${fraction(nanoseconds)}`;
  }

  parse(entry: string): bigint | undefined {
    return this.#entry.count(entry, readDateTime);
  }
}

/** [ns] The time since 1970 `text` spells as a date, `-` and a clock, or `undefined` when it spells none. */
function readDateTime(text: string): bigint | undefined {
  const split = text.lastIndexOf("-");
  const date = readDate(text.slice(0, split));
  const clock = readClock(text.slice(split + 1));
  return date === undefined || clock === undefined ? undefined : date + clock;
}

/** The sub-second part of `nanoseconds` as `.` and up to nine digits, trailing zeros dropped; empty on a whole second. */
function fraction(nanoseconds: bigint): string {
  const part = nanoseconds % second;
  if (part === 0n) {
    return "";
  }

  const digits = String(part).padStart(9, "0").replace(/0+$/, "");
  return `.${digits}`;
}
