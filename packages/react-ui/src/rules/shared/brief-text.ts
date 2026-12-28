import type { ValueFormatter } from "./value-formatter.ts";

/** Characters a long value keeps in accessible names and write feedback before `(len n)`. */
export const briefLength = 24;

/** `text` whole when short, else its first characters, `…` and `(len n)`. */
export function briefText(text: string): string {
  const characters = Array.from(text);
  if (characters.length <= briefLength) {
    return text;
  }

  return `${cut(characters)}… (len ${String(characters.length)})`;
}

/** `value` in quotes when short, else its first characters in quotes and `(len n)`, with `length` as n. */
export function briefQuoted(value: string, length: number): string {
  const characters = Array.from(value);
  if (characters.length <= briefLength) {
    return `"${value}"`;
  }

  return `"${cut(characters)}…" (len ${String(length)})`;
}

/** `value` as names and write feedback show it: the formatter's own brief form, or its text shortened. */
export function briefOf<T>(formatter: ValueFormatter<T>, value: T): string {
  return formatter.brief?.(value) ?? briefText(formatter.text(value));
}

function cut(characters: readonly string[]): string {
  return characters.slice(0, briefLength).join("");
}
