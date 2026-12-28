import { describe, expect, it } from "vitest";

import { addressCoder, type BaseCoder, baseCoders, CodecError } from "./base-coders.ts";

const path = "MAIN.x";

/** The coder for `name`, failing the test when the table has none. */
function coder(name: string): BaseCoder {
  const found = baseCoders.get(name);
  if (found === undefined) {
    throw new Error(`No coder for ${name}.`);
  }

  return found;
}

/** The bytes `name` writes for `value` at `bitSize`. */
function written(name: string, value: unknown, bitSize = coder(name).bitSize ?? 64): number[] {
  const bytes = new Uint8Array(Math.ceil(bitSize / 8));
  coder(name).write(new DataView(bytes.buffer), 0, bitSize, value, path);
  return [...bytes];
}

/** The value `name` reads from `bytes` at `bitSize`. */
function read(name: string, bytes: number[], bitSize = coder(name).bitSize ?? 64): unknown {
  return coder(name).read(new DataView(Uint8Array.from(bytes).buffer), 0, bitSize);
}

describe("baseCoders", () => {
  it("holds one row per base type of the Type Mapping", () => {
    const mapped = [
      ["BOOL", "BIT"],
      ["SINT", "INT", "DINT", "USINT", "UINT", "UDINT", "BYTE", "WORD", "DWORD"],
      ["LINT", "ULINT", "LWORD", "REAL", "LREAL"],
      ["TIME", "TOD", "DATE", "DT", "LTIME", "LDATE", "LDT", "LTOD"],
      ["XINT", "UXINT", "XWORD", "PVOID"],
    ].flat();

    expect(mapped.filter((name) => !baseCoders.has(name))).toEqual([]);
  });

  it("reads the .tmc's long spellings of the time-of-day and date-and-time types", () => {
    expect(coder("TIME_OF_DAY")).toBe(coder("TOD"));
    expect(coder("DATE_AND_TIME")).toBe(coder("DT"));
    expect(coder("LTIME_OF_DAY")).toBe(coder("LTOD"));
    expect(coder("LDATE_AND_TIME")).toBe(coder("LDT"));
  });

  it("stores integers little-endian", () => {
    expect(written("DINT", 0x12345678)).toEqual([0x78, 0x56, 0x34, 0x12]);
    expect(read("DINT", [0x78, 0x56, 0x34, 0x12])).toBe(0x12345678);
    expect(written("WORD", 0xabcd)).toEqual([0xcd, 0xab]);
  });

  it.each([
    ["SINT", -128, 127],
    ["USINT", 0, 255],
    ["BYTE", 0, 255],
    ["INT", -32768, 32767],
    ["UINT", 0, 65535],
    ["WORD", 0, 65535],
    ["DINT", -2147483648, 2147483647],
    ["UDINT", 0, 4294967295],
    ["DWORD", 0, 4294967295],
  ])("holds %s from %d to %d and rejects one past each end", (name, min, max) => {
    expect(read(name, written(name, min))).toBe(min);
    expect(read(name, written(name, max))).toBe(max);

    expect(() => written(name, min - 1)).toThrow(CodecError);
    expect(() => written(name, max + 1)).toThrow(CodecError);
  });

  it("rejects a fraction or a non-number for an integer, naming the path", () => {
    expect(() => written("INT", 1.5)).toThrow(/^MAIN\.x: expected an integer/);
    expect(() => written("INT", "1")).toThrow(CodecError);
  });

  it.each([
    ["LINT", -(2n ** 63n), 2n ** 63n - 1n],
    ["ULINT", 0n, 2n ** 64n - 1n],
    ["LWORD", 0n, 2n ** 64n - 1n],
    ["LTIME", 0n, 2n ** 64n - 1n],
    ["LDATE", 0n, 2n ** 64n - 1n],
    ["LDT", 0n, 2n ** 64n - 1n],
    ["LTOD", 0n, 2n ** 64n - 1n],
  ])("holds %s from %s to %s as bigint and rejects one past each end", (name, min, max) => {
    expect(read(name, written(name, min))).toBe(min);
    expect(read(name, written(name, max))).toBe(max);

    expect(() => written(name, min - 1n)).toThrow(CodecError);
    expect(() => written(name, max + 1n)).toThrow(CodecError);
  });

  it("keeps a 64-bit value above 2^53", () => {
    const aboveDouble = 2n ** 53n + 1n;

    expect(read("LINT", written("LINT", aboveDouble))).toBe(aboveDouble);
  });

  it("accepts a safe-integer number for a 64-bit type and rejects an unsafe one", () => {
    expect(read("LINT", written("LINT", -5))).toBe(-5n);

    expect(() => written("LINT", 2 ** 60)).toThrow(CodecError);
  });

  it("carries 32-bit time and date types as UDINT numbers", () => {
    for (const name of ["TIME", "TOD", "DATE", "DT"]) {
      expect(read(name, written(name, 86_400_000))).toBe(86_400_000);
    }
  });

  it("carries an OTCID as a UDINT number", () => {
    expect(read("OTCID", [0x78, 0x56, 0x34, 0x12])).toBe(0x12345678);
    expect(written("OTCID", 0x12345678)).toEqual([0x78, 0x56, 0x34, 0x12]);

    expect(() => written("OTCID", -1)).toThrow(CodecError);
    expect(() => written("OTCID", 2 ** 32)).toThrow(CodecError);
  });

  it("rounds a REAL to float32 and rejects one beyond its range", () => {
    expect(read("REAL", written("REAL", 0.1))).toBe(Math.fround(0.1));
    expect(read("LREAL", written("LREAL", 0.1))).toBe(0.1);

    expect(() => written("REAL", 1e39)).toThrow(/outside the REAL range/);
    expect(read("REAL", written("REAL", Number.POSITIVE_INFINITY))).toBe(Number.POSITIVE_INFINITY);
  });

  it("stores a BOOL as one byte and reads any nonzero byte as true", () => {
    expect(written("BOOL", true)).toEqual([1]);
    expect(read("BOOL", [0x80])).toBe(true);
    expect(read("BOOL", [0])).toBe(false);

    expect(() => written("BOOL", 1)).toThrow(CodecError);
  });

  it("reads and writes a BIT at its bit offset, keeping the bits around it", () => {
    const bytes = Uint8Array.of(0b0000_0000, 0b1111_1111);
    const view = new DataView(bytes.buffer);
    const bit = coder("BIT");

    bit.write(view, 3, 1, true, path);
    bit.write(view, 9, 1, false, path);

    expect([...bytes]).toEqual([0b0000_1000, 0b1111_1101]);
    expect(bit.read(view, 3, 1)).toBe(true);
    expect(bit.read(view, 8, 1)).toBe(true);
    expect(bit.read(view, 9, 1)).toBe(false);
  });

  it.each(["XINT", "UXINT", "XWORD", "PVOID"])("takes the width of %s from the holding row", (name) => {
    expect(coder(name).bitSize).toBeUndefined();
    expect(read(name, written(name, 7, 32), 32)).toBe(7);
    expect(read(name, written(name, 7n, 64), 64)).toBe(7n);
  });

  it("reads a signed platform integer with its sign", () => {
    expect(read("XINT", written("XINT", -1, 32), 32)).toBe(-1);
    expect(read("XINT", written("XINT", -1n, 64), 64)).toBe(-1n);

    expect(() => written("UXINT", -1, 32)).toThrow(CodecError);
  });

  it("reads an address as unsigned", () => {
    const bytes = [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];

    expect(addressCoder.read(new DataView(Uint8Array.from(bytes).buffer), 0, 64)).toBe(2n ** 64n - 1n);
  });
});
