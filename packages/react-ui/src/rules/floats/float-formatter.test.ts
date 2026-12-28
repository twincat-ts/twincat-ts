import { describe, expect, it } from "vitest";

import { FloatFormatter } from "./float-formatter.ts";
import { FloatWidth } from "./float-width.ts";

describe("FloatFormatter", () => {
  const real = new FloatFormatter(FloatWidth.real);
  const lreal = new FloatFormatter(FloatWidth.lreal);

  it("prints signed zeros, never a bare 0", () => {
    expect(real.text(-0)).toBe("-0");
    expect(real.text(0)).toBe("0");
    expect(lreal.text(-0)).toBe("-0");
  });

  it("prints the special values by name", () => {
    expect(lreal.text(NaN)).toBe("NaN");
    expect(lreal.text(Infinity)).toBe("+Inf");
    expect(lreal.text(-Infinity)).toBe("-Inf");
  });

  it("prints the shortest round-trip decimal of each width", () => {
    expect(real.text(Math.fround(0.1))).toBe("0.1");
    expect(real.text(FloatWidth.real.max)).toBe("3.4028235e+38");
    expect(lreal.text(0.1)).toBe("0.1");
    expect(lreal.text(-1500.25)).toBe("-1500.25");
  });

  it("shows -0 apart from +0 in the bits", () => {
    expect(real.bytes(-0)).toBe("16#8000_0000");
    expect(real.bytes(0)).toBe("16#0000_0000");
  });
});
