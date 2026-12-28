import { LayoutKind, StringEncoding, type StringLayout } from "@twincat-ts/protocol";
import { describe, expect, it } from "vitest";

import { CodecError } from "./base-coders.ts";
import { StringCoder } from "./string-coder.ts";

const path = "TestGlobals.TestStrings.Length10";

/** A `STRING(length)` layout in `encoding`. */
function layout(length: number, encoding: StringEncoding = StringEncoding.windows1252): StringLayout {
  const unitBits = encoding === StringEncoding.utf16 ? 16 : 8;
  return { kind: LayoutKind.string, bitSize: unitBits * (length + 1), length, encoding };
}

/** The bytes `value` is stored as in a `STRING(length)`, starting from `previous` bytes. */
function stored(coder: StringCoder, value: unknown, previous = 0xaa): number[] {
  const bytes = new Uint8Array(coder.byteSize).fill(previous);
  coder.write(new DataView(bytes.buffer), 0, value, path);
  return [...bytes];
}

/** The text a coder reads from `bytes`. */
function read(coder: StringCoder, bytes: readonly number[]): string {
  return coder.read(new DataView(Uint8Array.from(bytes).buffer), 0);
}

describe("StringCoder", () => {
  it("stores Windows-1252 as a PLC does", () => {
    const coder = new StringCoder(layout(10));
    const measured = [0x47, 0x72, 0xfc, 0xdf, 0x65, 0x20, 0xb1, 0xb0, 0xe9, 0x80];

    expect(stored(coder, "Grüße ±°é€")).toEqual([...measured, 0]);
    expect(read(coder, [...measured, 0])).toBe("Grüße ±°é€");
  });

  it("takes n + 1 bytes and zero-fills past the text", () => {
    const coder = new StringCoder(layout(80));

    expect(coder.byteSize).toBe(81);
    expect(stored(coder, "Hi")).toEqual([0x48, 0x69, ...new Array<number>(79).fill(0)]);
  });

  it("reads up to the first zero byte", () => {
    const coder = new StringCoder(layout(4));

    expect(read(coder, [0x41, 0x42, 0, 0x43, 0])).toBe("AB");
    expect(read(coder, [0, 0x41, 0x42, 0x43, 0])).toBe("");
  });

  it("reads a full string whose terminator is missing", () => {
    expect(read(new StringCoder(layout(2)), [0x41, 0x42, 0x43])).toBe("ABC");
  });

  it("holds exactly n characters and rejects n + 1, naming the path", () => {
    const coder = new StringCoder(layout(1));

    expect(read(coder, stored(coder, "x"))).toBe("x");
    expect(() => stored(coder, "xy")).toThrow(/^TestGlobals\.TestStrings\.Length10: the text takes 2 bytes/);
  });

  it("maps every Windows-1252 byte to one character and back", () => {
    const coder = new StringCoder(layout(255));
    const everyByte = Array.from({ length: 255 }, (_, index) => index + 1);
    const text = read(coder, [...everyByte, 0]);

    expect(text).toHaveLength(255);
    expect(stored(coder, text)).toEqual([...everyByte, 0]);
    expect(read(new StringCoder(layout(3)), [0x80, 0x8a, 0x9f, 0])).toBe("€ŠŸ");
  });

  it("rejects a character Windows-1252 cannot hold", () => {
    const coder = new StringCoder(layout(10));

    expect(() => stored(coder, "→")).toThrow(/"→" has no Windows-1252 byte/);
    expect(() => stored(coder, "😀")).toThrow(CodecError);
  });

  it("rejects a zero character and a non-string", () => {
    const coder = new StringCoder(layout(10));

    expect(() => stored(coder, "a\0b")).toThrow(CodecError);
    expect(() => stored(coder, 5)).toThrow(/expected a string/);
  });

  it("stores UTF-8 under TcEncoding and counts its length in bytes", () => {
    const coder = new StringCoder(layout(7, StringEncoding.utf8));
    const bytes = [0x47, 0x72, 0xc3, 0xbc, 0xe2, 0x82, 0xac, 0];

    expect(stored(coder, "Grü€")).toEqual(bytes);
    expect(read(coder, bytes)).toBe("Grü€");
    expect(read(coder, stored(coder, "→é"))).toBe("→é");

    expect(() => stored(coder, "Grüße€")).toThrow(/takes 10 bytes/);
  });

  it("keeps a leading byte-order mark as text", () => {
    const coder = new StringCoder(layout(6, StringEncoding.utf8));

    expect(read(coder, stored(coder, "\uFEFFa"))).toBe("\uFEFFa");
  });

  it("rejects an unpaired surrogate under UTF-8", () => {
    expect(() => stored(new StringCoder(layout(6, StringEncoding.utf8)), "\uD800")).toThrow(/unpaired surrogate/);
  });

  it("stores a WSTRING as UTF-16LE with a two-byte terminator", () => {
    const coder = new StringCoder(layout(3, StringEncoding.utf16));

    expect(stored(coder, "A€")).toEqual([0x41, 0, 0xac, 0x20, 0, 0, 0, 0]);
    expect(read(coder, [0x00, 0x41, 0, 0, 0x42, 0, 0, 0])).toBe("䄀");
  });
});
