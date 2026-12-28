import { describe, expect, it } from "vitest";

import { Int64Formatter } from "./int64-formatter.ts";
import { Int64Types } from "./int64-type.ts";

describe("Int64Formatter", () => {
  it("shows every digit of a value past 2^53", () => {
    const formatter = new Int64Formatter(Int64Types.ULINT);

    expect(formatter.text(9_007_199_254_740_993n)).toBe("9007199254740993");
    expect(formatter.text(18_446_744_073_709_551_615n)).toBe("18446744073709551615");
  });

  it("shows the 64-bit pattern grouped by 16 bits", () => {
    const formatter = new Int64Formatter(Int64Types.LINT);

    expect(formatter.bytes(-1n)).toBe("16#FFFF_FFFF_FFFF_FFFF");
    expect(formatter.bytes(9_007_199_254_740_993n)).toBe("16#0020_0000_0000_0001");
  });

  it("follows a time value with its IEC literal", () => {
    const formatter = new Int64Formatter(Int64Types.LTIME);

    expect(formatter.text(93_784_005_006_007n)).toBe("93784005006007 · LTIME#1d2h3m4s5ms6us7ns");
  });
});
