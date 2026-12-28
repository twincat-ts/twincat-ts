import { describe, expect, it } from "vitest";

import { EnumBaseRange } from "./enum-base-range.ts";

describe("EnumBaseRange", () => {
  it("bounds signed and unsigned types by their width", () => {
    expect([EnumBaseRange.of("SINT")?.min, EnumBaseRange.of("SINT")?.max]).toEqual([-128n, 127n]);
    expect([EnumBaseRange.of("BYTE")?.min, EnumBaseRange.of("BYTE")?.max]).toEqual([0n, 255n]);
    expect([EnumBaseRange.of("UDINT")?.min, EnumBaseRange.of("UDINT")?.max]).toEqual([0n, 4294967295n]);
    expect([EnumBaseRange.of("LINT")?.min, EnumBaseRange.of("LINT")?.max]).toEqual([-(2n ** 63n), 2n ** 63n - 1n]);
  });

  it("knows no range for a type that is no integer", () => {
    expect(EnumBaseRange.of("REAL")).toBeUndefined();
  });

  it("marks only the 64-bit types as wide", () => {
    expect(EnumBaseRange.of("LINT")?.wide).toBe(true);
    expect(EnumBaseRange.of("DINT")?.wide).toBe(false);
  });

  it("holds its bounds and nothing past them", () => {
    const sint = EnumBaseRange.of("SINT");

    expect(sint?.contains(-128n)).toBe(true);
    expect(sint?.contains(127n)).toBe(true);
    expect(sint?.contains(128n)).toBe(false);
  });
});
