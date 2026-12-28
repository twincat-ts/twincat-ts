import { TextDecoder } from "node:util";

import { StringEncoding, type StringLayout } from "@twincat-ts/protocol";

import { CodecError, describe } from "./base-coders.ts";

/** One decoder per Unicode encoding; `ignoreBOM` keeps a leading U+FEFF as text. */
const unicodeDecoders: ReadonlyMap<StringEncoding, TextDecoder> = new Map([
  [StringEncoding.utf8, new TextDecoder(StringEncoding.utf8, { ignoreBOM: true })],
  [StringEncoding.utf16, new TextDecoder(StringEncoding.utf16, { ignoreBOM: true })],
]);
const utf8Encoder = new TextEncoder();

// Node's TextDecoder decodes "windows-1252" as Latin-1, so the code page's 0x80..0x9F row is spelled out.
const windows1252Row80 = [
  0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f,
  0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
];

/** The character of each Windows-1252 byte. */
const windows1252Characters: readonly string[] = Array.from({ length: 256 }, (_, byte) =>
  String.fromCodePoint(windows1252Row80[byte - 0x80] ?? byte),
);

/** The Windows-1252 byte of each character the code page holds. */
const windows1252Bytes: ReadonlyMap<string, number> = new Map(
  windows1252Characters.map((character, byte): [string, number] => [character, byte]),
);

/** Reads and writes one `STRING(n)` in its code page: `n` characters and a zero terminator, zero-filled. */
export class StringCoder {
  readonly #layout: StringLayout;

  constructor(layout: StringLayout) {
    this.#layout = layout;
  }

  /** [B] Size of the string's bytes, terminator included. */
  get byteSize(): number {
    return Math.ceil(this.#layout.bitSize / 8);
  }

  /** [B] Most bytes the text may take, leaving room for the terminator. */
  get #capacity(): number {
    return this.#layout.encoding === StringEncoding.utf16 ? this.#layout.length * 2 : this.#layout.length;
  }

  /** The text up to the first terminator. */
  read(view: DataView, byteOffset: number): string {
    const bytes = new Uint8Array(view.buffer, view.byteOffset + byteOffset, this.byteSize);
    const end = this.#terminator(bytes);
    const text = bytes.subarray(0, end);
    if (this.#layout.encoding === StringEncoding.windows1252) {
      return Array.from(text, (byte) => windows1252Characters[byte] ?? "").join("");
    }

    return decoder(this.#layout.encoding).decode(text);
  }

  /** Stores `value`; throws a `CodecError` naming `path` when it is too long or holds a character the code page lacks. */
  write(view: DataView, byteOffset: number, value: unknown, path: string): void {
    if (typeof value !== "string") {
      throw new CodecError(path, `expected a string, got ${describe(value)}.`);
    }

    if (value.includes("\0")) {
      throw new CodecError(path, "a PLC string cannot hold a zero character.");
    }

    const encoded = this.#encode(value, path);
    if (encoded.length > this.#capacity) {
      const limit = `${String(this.#capacity)} bytes`;
      throw new CodecError(path, `the text takes ${String(encoded.length)} bytes, more than the ${limit} it holds.`);
    }

    const target = new Uint8Array(view.buffer, view.byteOffset + byteOffset, this.byteSize);
    target.fill(0);
    target.set(encoded);
  }

  #encode(text: string, path: string): Uint8Array {
    if (this.#layout.encoding === StringEncoding.windows1252) {
      return encodeWindows1252(text, path);
    }

    if (!text.isWellFormed()) {
      throw new CodecError(path, `the text holds an unpaired surrogate, which ${this.#layout.encoding} cannot hold.`);
    }

    if (this.#layout.encoding === StringEncoding.utf8) {
      return utf8Encoder.encode(text);
    }

    const bytes = new Uint8Array(text.length * 2);
    const units = new DataView(bytes.buffer);
    for (let index = 0; index < text.length; index++) {
      units.setUint16(index * 2, text.charCodeAt(index), true);
    }

    return bytes;
  }

  #terminator(bytes: Uint8Array): number {
    const step = this.#layout.encoding === StringEncoding.utf16 ? 2 : 1;
    for (let index = 0; index + step <= bytes.length; index += step) {
      if (bytes[index] === 0 && bytes[index + step - 1] === 0) {
        return index;
      }
    }

    return bytes.length - (bytes.length % step);
  }
}

function decoder(encoding: StringEncoding): TextDecoder {
  const found = unicodeDecoders.get(encoding);
  if (found === undefined) {
    throw new Error(`No decoder for ${encoding}.`);
  }

  return found;
}

function encodeWindows1252(text: string, path: string): Uint8Array {
  const bytes: number[] = [];
  for (const character of text) {
    const byte = windows1252Bytes.get(character);
    if (byte === undefined) {
      throw new CodecError(path, `"${character}" has no Windows-1252 byte.`);
    }

    bytes.push(byte);
  }

  return Uint8Array.from(bytes);
}
