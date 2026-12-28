import { describe, expect, it } from "vitest";

import { accept, reject } from "../shared/value-parser.ts";
import { IntegerLiteral } from "./integer-literal.ts";
import { IntegerTypes } from "./integer-types.ts";

describe("IntegerLiteral.parse", () => {
  const int = new IntegerLiteral(IntegerTypes.INT);

  it("reads decimal with a sign and digit separators", () => {
    expect(int.parse("-32768")).toEqual(accept(-32768n));
    expect(int.parse(" +1_234 ")).toEqual(accept(1234n));
  });

  it("reads 16# hex as the storage bit pattern", () => {
    expect(int.parse("16#1234")).toEqual(accept(0x1234n));
    expect(int.parse("16#ffff")).toEqual(accept(-1n));
    expect(int.parse("16#8000")).toEqual(accept(-32768n));
  });

  it("rejects a decimal out of range with the type's bounds", () => {
    expect(int.parse("32768")).toEqual(reject("Out of range. Allowed: -32768..32767"));
  });

  it("rejects hex wider than the storage", () => {
    expect(int.parse("16#1_0000")).toEqual(reject("Out of range. Allowed: -32768..32767"));
  });

  it("rejects text that is no integer literal", () => {
    expect(int.parse("1.5").ok).toBe(false);
    expect(int.parse("16#").ok).toBe(false);
    expect(int.parse("0x12").ok).toBe(false);
    expect(int.parse("1__2").ok).toBe(false);
    expect(int.parse("").ok).toBe(false);
  });
});

describe("IntegerLiteral.hex", () => {
  it("pads to the width and groups by 16 bits", () => {
    expect(new IntegerLiteral(IntegerTypes.SINT).hex(-128n)).toBe("16#80");
    expect(new IntegerLiteral(IntegerTypes.WORD).hex(0x12n)).toBe("16#0012");
    expect(new IntegerLiteral(IntegerTypes.DINT).hex(-1n)).toBe("16#FFFF_FFFF");
    expect(new IntegerLiteral(IntegerTypes.UDINT).hex(0x12345678n)).toBe("16#1234_5678");
  });
});
