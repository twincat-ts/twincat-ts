import { describe, expect, it } from "vitest";

import { IntegerRange } from "./integer-range.ts";

describe("IntegerRange", () => {
  it("spans the full two's-complement range of a signed type", () => {
    const range = IntegerRange.signedOf("INT", 16);

    expect([range.min, range.max, range.signed]).toEqual([-32768n, 32767n, true]);
  });

  it("spans zero to all ones for an unsigned type", () => {
    const range = IntegerRange.unsignedOf("UDINT", 32);

    expect([range.min, range.max, range.signed]).toEqual([0n, 4294967295n, false]);
  });

  it("keeps the width and sign of its base when limited", () => {
    const range = IntegerRange.signedOf("SINT", 8).limited("SINT (-10..10)", -10n, 10n);

    expect([range.name, range.bits, range.signed]).toEqual(["SINT (-10..10)", 8, true]);
    expect(range.contains(-10n)).toBe(true);
    expect(range.contains(11n)).toBe(false);
  });

  it("states its bounds, as powers of two on a 64-bit type", () => {
    expect(IntegerRange.signedOf("SINT", 8).bounds).toBe("-128..127");
    expect(IntegerRange.signedOf("LINT", 64).bounds).toBe("-2^63..2^63-1");
    expect(IntegerRange.unsignedOf("LWORD", 64).bounds).toBe("0..2^64-1");
  });

  it("maps negative values to and from their bit pattern", () => {
    const range = IntegerRange.signedOf("SINT", 8);

    expect(range.toPattern(-128n)).toBe(0x80n);
    expect(range.fromPattern(0xffn)).toBe(-1n);
    expect(range.fromPattern(0x7fn)).toBe(127n);
  });

  it("reads every pattern of an unsigned type as non-negative", () => {
    const range = IntegerRange.unsignedOf("BYTE", 8);

    expect(range.fromPattern(0xffn)).toBe(255n);
  });
});
