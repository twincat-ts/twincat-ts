import { briefLength, briefQuoted, briefText } from "../shared/brief-text.ts";
import type { ValueFormatter } from "../shared/value-formatter.ts";
import { LeafFamily, type LeafType } from "./leaf-type.ts";

/** What a leaf shows when it holds no value, as an unset `REFERENCE TO` does. */
const unsetText = "unset";

/** How a tree leaf's value displays and pre-fills a draft field, by its PLC type. */
export class LeafFormatter implements ValueFormatter<unknown> {
  readonly type: LeafType;

  constructor(type: LeafType) {
    this.type = type;
  }

  /** The value as the tree shows it, such as `Auto (2)`, `-0` or `16#0000_7FF6_1234_5678`. */
  text(value: unknown): string {
    switch (this.type.family) {
      case LeafFamily.enumeration:
        return this.#enumText(value);
      case LeafFamily.address:
        return addressText(value);
      case LeafFamily.reference:
        return this.#referencedText(value);
      default:
        return plainText(value);
    }
  }

  /** The value as write feedback shows it; long text keeps its first characters plus `(len n)`. */
  brief(value: unknown): string {
    if (typeof value !== "string") {
      return briefText(this.text(value));
    }

    const length = Array.from(value).length;
    return length > briefLength ? briefQuoted(value, length) : this.text(value);
  }

  /** The value as a draft field's text, which the leaf's parser reads back to the same value. */
  draftText(value: unknown): string {
    if (typeof value === "string") {
      return value;
    }

    if (this.type.family === LeafFamily.enumeration) {
      return this.#memberName(value) ?? plainText(value);
    }

    return plainText(value);
  }

  #enumText(value: unknown): string {
    const name = this.#memberName(value) ?? "Undeclared";
    return `${name} (${plainText(value)})`;
  }

  #memberName(value: unknown): string | undefined {
    for (const [name, member] of this.type.members) {
      if (member === value) {
        return name;
      }
    }

    return undefined;
  }

  #referencedText(value: unknown): string {
    const referenced = this.type.referenced;
    if (referenced === undefined || value === undefined) {
      return plainText(value);
    }

    return new LeafFormatter(referenced).text(value);
  }
}

/** A value by its JavaScript type: `TRUE`, `-0`, `NaN`, `+Inf`, quoted text, or members in braces. */
export function plainText(value: unknown): string {
  switch (typeof value) {
    case "boolean":
      return value ? "TRUE" : "FALSE";
    case "number":
      return floatText(value);
    case "bigint":
      return String(value);
    case "string":
      return JSON.stringify(value);
    case "undefined":
      return unsetText;
    default:
      return compositeText(value);
  }
}

function floatText(value: number): string {
  if (Object.is(value, -0)) {
    return "-0";
  }

  if (value === Number.POSITIVE_INFINITY) {
    return "+Inf";
  }

  if (value === Number.NEGATIVE_INFINITY) {
    return "-Inf";
  }

  return String(value);
}

function compositeText(value: unknown): string {
  if (Array.isArray(value)) {
    const items: readonly unknown[] = value;
    return `[${items.map(plainText).join(", ")}]`;
  }

  if (typeof value !== "object" || value === null) {
    return String(value);
  }

  const members = Object.entries(value).map(([name, member]) => `${name}: ${plainText(member)}`);
  return `{ ${members.join(", ")} }`;
}

/** An address in `16#` hex, 16 digits for a 64-bit `bigint` and 8 for a 32-bit `number`, grouped by 4. */
function addressText(value: unknown): string {
  if (typeof value !== "bigint" && typeof value !== "number") {
    return plainText(value);
  }

  const digits = typeof value === "bigint" ? 16 : 8;
  const hex = BigInt(value).toString(16).toUpperCase().padStart(digits, "0");
  const groups = hex.match(/.{1,4}/g) ?? [hex];
  return `16#${groups.join("_")}`;
}
