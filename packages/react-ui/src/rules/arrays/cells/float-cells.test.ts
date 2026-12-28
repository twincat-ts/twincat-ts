import { describe, expect, it } from "vitest";

import { FloatCells } from "./float-cells.ts";

const cells = FloatCells.lreal;

describe("FloatCells", () => {
  it("prints -0 and the special values by name", () => {
    expect(cells.text(-0)).toBe("-0");
    expect(cells.text(Number.NaN)).toBe("NaN");
    expect(cells.text(Number.POSITIVE_INFINITY)).toBe("+Inf");
    expect(cells.text(Number.NEGATIVE_INFINITY)).toBe("-Inf");
    expect(cells.text(0.1)).toBe("0.1");
  });

  it("reads decimals, exponents and the special values", () => {
    expect(cells.parse("1.5e3")).toEqual({ ok: true, value: 1500 });
    expect(cells.parse("inf")).toEqual({ ok: true, value: Number.POSITIVE_INFINITY });
    expect(cells.parse("-Inf")).toEqual({ ok: true, value: Number.NEGATIVE_INFINITY });

    const negativeZero = cells.parse("-0");

    expect(negativeZero.ok && Object.is(negativeZero.value, -0)).toBe(true);
  });

  it("rejects text that is not a number", () => {
    expect(cells.parse("0x10").ok).toBe(false);
    expect(cells.parse("").ok).toBe(false);
  });
});
