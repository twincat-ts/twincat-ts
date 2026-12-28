/** [ns] One microsecond. */
export const microsecond = 1_000n;

/** [ns] One millisecond. */
export const millisecond = 1_000_000n;

/** [ns] One second. */
export const second = 1_000_000_000n;

/** [ns] One minute. */
export const minute = 60n * second;

/** [ns] One hour. */
export const hour = 60n * minute;

/** [ns] One day. */
export const day = 24n * hour;

/** [ms] One day, as `Date` counts it. */
export const dayMs = 86_400_000;

/** Digits a second's fraction holds, down to one nanosecond. */
const fractionDigits = 9;

/** Whole amounts of each unit in falling order, such as `1d2h3m4s5ms`; each group is one unit's amount. */
const durationPattern = /^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m(?!s))?(?:(\d+)s)?(?:(\d+)ms)?(?:(\d+)us)?(?:(\d+)ns)?$/i;

/** [ns] The unit of each `durationPattern` group. */
const durationUnits = [day, hour, minute, second, millisecond, microsecond, 1n];

/** A 24-hour clock, such as `12:00`, `12:00:00` or `12:00:00.5`. */
const clockPattern = /^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.(\d{1,9}))?)?$/;

/** A calendar date, such as `2000-01-31`. */
const datePattern = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

/** `entry` without its type prefix, which may be left out; `undefined` when it carries another type's. */
export function bodyOf(entry: string, prefixes: readonly string[]): string | undefined {
  const text = entry.trim();
  const mark = text.indexOf("#");
  if (mark < 0) {
    return text;
  }

  return prefixes.includes(text.slice(0, mark).toUpperCase()) ? text.slice(mark + 1) : undefined;
}

/** [ns] The duration `text` spells, or `undefined` when it spells none. */
export function readDuration(text: string): bigint | undefined {
  const amounts = durationPattern.exec(text)?.slice(1);
  if (amounts === undefined || text === "") {
    return undefined;
  }

  return durationUnits.reduce((total, unit, index) => total + BigInt(amounts[index] ?? 0) * unit, 0n);
}

/** [ns] The time since midnight `text` spells, or `undefined` when it spells none. */
export function readClock(text: string): bigint | undefined {
  const parts = clockPattern.exec(text);
  if (parts === null) {
    return undefined;
  }

  const [, hours = "0", minutes = "0", seconds = "0", fraction = ""] = parts;
  const nanoseconds = BigInt(fraction.padEnd(fractionDigits, "0"));
  return BigInt(hours) * hour + BigInt(minutes) * minute + BigInt(seconds) * second + nanoseconds;
}

/** [ns] The midnight since 1970 `text` spells, or `undefined` for a date before then or one no calendar holds. */
export function readDate(text: string): bigint | undefined {
  const parts = datePattern.exec(text);
  if (parts === null) {
    return undefined;
  }

  const [year, month, date] = parts.slice(1).map(Number);
  const at = new Date(Date.UTC(year ?? 0, (month ?? 0) - 1, date));
  if (at.getTime() < 0 || at.getUTCMonth() + 1 !== month || at.getUTCDate() !== date) {
    return undefined;
  }

  return BigInt(at.getTime() / dayMs) * day;
}
