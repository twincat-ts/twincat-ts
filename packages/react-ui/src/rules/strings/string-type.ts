import type { NodeMeta } from "@twincat-ts/protocol";

import type { TypeTable } from "../shared/type-table.ts";

/** `STRING(n)`; the length is the first group. */
const sizedPattern = /^STRING\((\d+)\)$/;

/** Length of a `STRING` that states none. */
const defaultLength = 80;

/** Pragma that sets a string's encoding. */
const encodingPragma = "TcEncoding";

/** Highest code point that is still ASCII. */
const asciiMax = 127;

const utf8Encoder = new TextEncoder();

/** A PLC `STRING(n)`: how much text it holds, in which encoding, and how a text measures against it. */
export class StringType {
  /** The declared string type, such as `STRING(23)` or a bare `STRING`. */
  readonly name: string;
  /** The `n` of `STRING(n)`: characters in the code page, bytes in UTF-8. */
  readonly length: number;
  /** Whether the member's `TcEncoding` pragma makes the text UTF-8 instead of Windows-1252; TwinCAT ignores the pragma on an alias type. */
  readonly utf8: boolean;

  private constructor(name: string, length: number, utf8: boolean) {
    this.name = name;
    this.length = length;
    this.utf8 = utf8;
  }

  /** The string type of a node, following an alias to its base; `undefined` for a node that is no string. */
  static of(meta: NodeMeta, types: TypeTable): StringType | undefined {
    const name = types.baseOf(meta.type.name) ?? meta.type.name;
    const length = declaredLength(name);
    if (length === undefined) {
      return undefined;
    }

    const utf8 = isUtf8(meta.attributes[encodingPragma]);
    return new StringType(name, length, utf8);
  }

  /** The type as the row labels it, such as `STRING(20) UTF-8`. */
  get label(): string {
    return this.utf8 ? `${this.name} UTF-8` : this.name;
  }

  /** How much text fits, such as `80 characters`, or `20 bytes` in UTF-8. */
  get capacity(): string {
    const unit = this.utf8 ? "byte" : "character";
    return `${String(this.length)} ${unit}${this.length === 1 ? "" : "s"}`;
  }

  /** How much of the string `text` takes: characters in the code page, bytes in UTF-8. */
  measure(text: string): number {
    return this.utf8 ? utf8Encoder.encode(text).length : Array.from(text).length;
  }

  /** Whether `text` fits in `length`. */
  fits(text: string): boolean {
    return this.measure(text) <= this.length;
  }

  /** `text` against the length, such as `len 12 / 80`, or `len 18 / 20 bytes` in UTF-8. */
  size(text: string): string {
    return `len ${this.fill(text)}`;
  }

  /** `text` against the length without a lead word, such as `12 / 80`, or `18 / 20 bytes` in UTF-8. */
  fill(text: string): string {
    const unit = this.utf8 ? " bytes" : "";
    return `${String(this.measure(text))} / ${String(this.length)}${unit}`;
  }

  /** The longest leading part of `text` that fits, cut between characters. */
  leadingFit(text: string): string {
    let fitted = "";
    for (const character of text) {
      if (!this.fits(fitted + character)) {
        break;
      }

      fitted += character;
    }

    return fitted;
  }

  /** How many characters of `text` lie above 127. */
  static nonAscii(text: string): number {
    return Array.from(text).filter((character) => (character.codePointAt(0) ?? 0) > asciiMax).length;
  }
}

/** The `n` of `STRING(n)`, 80 for a bare `STRING`, or `undefined` for a name that is no string type. */
function declaredLength(name: string): number | undefined {
  if (name === "STRING") {
    return defaultLength;
  }

  const digits = sizedPattern.exec(name)?.[1];
  return digits === undefined ? undefined : Number(digits);
}

function isUtf8(pragma: string | true | undefined): boolean {
  return typeof pragma === "string" && pragma.toLowerCase() === "utf-8";
}
