/** A free entry parsed: the value to write, or the inline error that blocks it. */
export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

/** A parse that produced `value`. */
export function accept<T>(value: T): Parsed<T> {
  return { ok: true, value };
}

/** A parse that failed with the inline `error`, such as `Not an integer: enter decimal or 16# hex.`. */
export function reject(error: string): Parsed<never> {
  return { ok: false, error };
}

/** A parse that failed because the value lies outside `min..max`, stating them as every range error does. */
export function outOfRange(min: bigint | number | string, max: bigint | number | string): Parsed<never> {
  return reject(`Out of range. Allowed: ${String(min)}..${String(max)}`);
}

/** How a family of PLC values reads free entry; one class per family implements it, checking range or length. */
export interface ValueParser<T> {
  /** What an empty input shows in grey, such as the allowed range `-128..127`; none when left out. */
  readonly placeholder?: string;
  /** The value `entry` stands for, or the inline error; never sends anything. */
  parse(entry: string): Parsed<T>;
  /** A line shown under the input as it is typed, such as `len 12 / 80`, or `undefined` for none. */
  hint?(entry: string): string | undefined;
}
