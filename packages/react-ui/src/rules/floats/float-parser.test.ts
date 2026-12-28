import { describe, expect, it } from "vitest";

import { FloatParser } from "./float-parser.ts";
import { FloatWidth } from "./float-width.ts";

describe("FloatParser", () => {
  const real = new FloatParser(FloatWidth.real);
  const lreal = new FloatParser(FloatWidth.lreal);

  it("accepts decimals and exponents", () => {
    expect(lreal.parse("1.5e3")).toEqual({ ok: true, value: 1500 });
    expect(lreal.parse("-.25")).toEqual({ ok: true, value: -0.25 });
    expect(lreal.parse(" 42 ")).toEqual({ ok: true, value: 42 });
  });

  it("keeps the sign of -0", () => {
    const parsed = lreal.parse("-0");

    expect(parsed.ok && Object.is(parsed.value, -0)).toBe(true);
  });

  it("accepts NaN, Inf and -Inf", () => {
    const nan = lreal.parse("NaN");

    expect(nan.ok && Number.isNaN(nan.value)).toBe(true);
    expect(lreal.parse("Inf")).toEqual({ ok: true, value: Infinity });
    expect(lreal.parse("+inf")).toEqual({ ok: true, value: Infinity });
    expect(lreal.parse("-Infinity")).toEqual({ ok: true, value: -Infinity });
  });

  it("rejects text that is no number", () => {
    expect(lreal.parse("").ok).toBe(false);
    expect(lreal.parse("0x10").ok).toBe(false);
    expect(lreal.parse("1,5")).toEqual({
      ok: false,
      error: "Not a number for LREAL. Enter a decimal, an exponent, -0, NaN, Inf or -Inf.",
    });
  });

  it("rejects a finite value past the width's range", () => {
    expect(real.parse("1e39")).toEqual({ ok: false, error: "Out of range. Allowed: -3.4028235e+38..3.4028235e+38" });
    expect(lreal.parse("1e400").ok).toBe(false);
  });

  it("rounds a REAL to the value it stores, hinting only when that differs from the entry", () => {
    expect(real.parse("0.1")).toEqual({ ok: true, value: Math.fround(0.1) });
    expect(real.hint("0.1")).toBeUndefined();
    expect(real.hint("0.123456789")).toBe("Stores 0.12345679");
    expect(real.hint("NaN")).toBeUndefined();
    expect(real.hint("abc")).toBeUndefined();
  });
});
