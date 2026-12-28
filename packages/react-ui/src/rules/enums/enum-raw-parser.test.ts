import { describe, expect, it } from "vitest";

import { E_LargeCode, E_Mode, fakeTypes } from "../testing/fake-types.ts";
import { EnumRawParser } from "./enum-raw-parser.ts";
import { EnumType } from "./enum-type.ts";

describe("EnumRawParser", () => {
  const mode = new EnumRawParser(new EnumType("E_Mode", E_Mode, fakeTypes));

  it("accepts a declared or undeclared value in decimal or 16# hex", () => {
    expect(mode.parse("2")).toEqual({ ok: true, value: 2 });
    expect(mode.parse("99")).toEqual({ ok: true, value: 99 });
    expect(mode.parse("16#FF")).toEqual({ ok: true, value: 255 });
  });

  it("rejects a value outside the base type", () => {
    expect(mode.parse("256")).toEqual({ ok: false, error: "Out of range. Allowed: 0..255" });
    expect(mode.parse("-1").ok).toBe(false);
  });

  it("accepts a member name in any case", () => {
    expect(mode.parse("Auto")).toEqual({ ok: true, value: 2 });
    expect(mode.parse(" auto ")).toEqual({ ok: true, value: 2 });
  });

  it("rejects text that is neither a member nor an integer", () => {
    expect(mode.parse("1.5").ok).toBe(false);
    expect(mode.parse("Automatic").ok).toBe(false);
  });

  it("checks integer syntax only while the base is unknown", () => {
    const unknown = new EnumRawParser(new EnumType("E_Unknown", { A: 0 }, fakeTypes));

    expect(unknown.parse("70000")).toEqual({ ok: true, value: 70000 });
  });

  it("parses a 64-bit enum's value as bigint, without losing precision", () => {
    const large = new EnumRawParser(new EnumType("E_LargeCode", E_LargeCode, fakeTypes));

    expect(large.parse("9007199254740993")).toEqual({ ok: true, value: 9007199254740993n });
  });

  it("hints at the member a number writes, and says nothing on a name", () => {
    expect(mode.hint("2")).toBe("Auto (2)");
    expect(mode.hint("7")).toBe("Undeclared (7)");
    expect(mode.hint("Auto")).toBeUndefined();
  });
});
