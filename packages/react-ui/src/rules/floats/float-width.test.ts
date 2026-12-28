import { describe, expect, it } from "vitest";

import { fakeTypes } from "../testing/fake-types.ts";
import { FloatWidth } from "./float-width.ts";

describe("FloatWidth", () => {
  it("resolves REAL, LREAL and an LREAL alias, and nothing else", () => {
    expect(FloatWidth.of("REAL", fakeTypes)).toBe(FloatWidth.real);
    expect(FloatWidth.of("LREAL", fakeTypes)).toBe(FloatWidth.lreal);
    expect(FloatWidth.of("T_Speed", fakeTypes)).toBe(FloatWidth.lreal);
    expect(FloatWidth.of("INT", fakeTypes)).toBeUndefined();
  });

  it("shows the 32 REAL bits grouped by 16", () => {
    const real = FloatWidth.real;

    expect(real.hex(1)).toBe("16#3F80_0000");
    expect(real.hex(-0)).toBe("16#8000_0000");
    expect(real.hex(Infinity)).toBe("16#7F80_0000");
    expect(real.hex(NaN)).toBe("16#7FC0_0000");
    expect(real.hex(real.smallestSubnormal)).toBe("16#0000_0001");
  });

  it("shows the 64 LREAL bits grouped by 16", () => {
    const lreal = FloatWidth.lreal;

    expect(lreal.hex(1)).toBe("16#3FF0_0000_0000_0000");
    expect(lreal.hex(-0)).toBe("16#8000_0000_0000_0000");
    expect(lreal.hex(lreal.smallestSubnormal)).toBe("16#0000_0000_0000_0001");
  });

  it("finds the shortest decimal a REAL reads back as", () => {
    const real = FloatWidth.real;

    expect(real.shortest(Math.fround(0.1))).toBe(0.1);
    expect(real.shortest(real.max)).toBe(3.4028235e38);
    expect(real.shortest(real.smallestSubnormal)).toBe(1e-45);
    expect(Math.fround(real.shortest(real.smallestSubnormal))).toBe(real.smallestSubnormal);
  });

  it("keeps an LREAL as it is", () => {
    expect(FloatWidth.lreal.shortest(0.1)).toBe(0.1);
    expect(FloatWidth.lreal.stored(0.1)).toBe(0.1);
  });
});
