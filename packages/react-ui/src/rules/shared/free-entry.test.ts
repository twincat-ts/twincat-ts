import { describe, expect, it } from "vitest";

import { FreeEntry } from "./free-entry.ts";
import type { ValueFormatter } from "./value-formatter.ts";
import { accept, type Parsed, reject, type ValueParser } from "./value-parser.ts";

/** A parser for SINT decimals, with a length hint. */
class SintParser implements ValueParser<number> {
  parse(entry: string): Parsed<number> {
    if (!/^-?\d+$/.test(entry)) {
      return reject("Enter a decimal integer.");
    }

    const value = Number(entry);
    return value < -128 || value > 127 ? reject("Out of range. Allowed: -128..127") : accept(value);
  }

  hint(entry: string): string {
    return `len ${String(entry.length)}`;
  }
}

const decimal: ValueFormatter<number> = { text: (value) => String(value) };

describe("FreeEntry", () => {
  it("yields the parsed value and names the write after it", () => {
    const entry = new FreeEntry("-128", new SintParser());

    expect(entry.value).toBe(-128);
    expect(entry.error).toBeUndefined();
    expect(entry.blockedReason).toBeUndefined();
    expect(entry.writeName("MAIN.ints.s8", decimal)).toBe("Write -128 to MAIN.ints.s8");
  });

  it("shows the parser's error and blocks the write", () => {
    const entry = new FreeEntry("200", new SintParser());

    expect(entry.value).toBeUndefined();
    expect(entry.error).toBe("Out of range. Allowed: -128..127");
    expect(entry.blockedReason).toBe("Out of range. Allowed: -128..127");
    expect(entry.writeName("MAIN.ints.s8", decimal)).toBe("Write to MAIN.ints.s8");
  });

  it("shows no error for an empty input but still blocks the write", () => {
    const entry = new FreeEntry("", new SintParser());

    expect(entry.error).toBeUndefined();
    expect(entry.blockedReason).toBe("Enter a value first.");
  });

  it("shortens a long value in the write name", () => {
    const anyText: ValueParser<string> = { parse: (text) => accept(text) };
    const plain: ValueFormatter<string> = { text: (value) => value };

    const entry = new FreeEntry("B".repeat(255), anyText);

    expect(entry.writeName("Length255", plain)).toBe(`Write ${"B".repeat(24)}… (len 255) to Length255`);
  });

  it("allows an empty input that the parser accepts", () => {
    const anyText: ValueParser<string> = { parse: (text) => accept(text) };

    const entry = new FreeEntry("", anyText);

    expect(entry.value).toBe("");
    expect(entry.blockedReason).toBeUndefined();
  });

  it("passes the parser's hint through, and none when it has no hint", () => {
    expect(new FreeEntry("12", new SintParser()).hint).toBe("len 2");
    expect(new FreeEntry("12", { parse: () => accept(1) }).hint).toBeUndefined();
  });
});
