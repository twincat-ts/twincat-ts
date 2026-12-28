import { describe, expect, it } from "vitest";

import { accept, reject } from "../shared/value-parser.ts";
import { fakeTypes } from "../testing/fake-types.ts";
import { LeafParser } from "./leaf-parser.ts";
import { LeafType } from "./leaf-type.ts";

function parser(typeName: string): LeafParser {
  return new LeafParser(LeafType.of(typeName, fakeTypes));
}

describe("LeafParser", () => {
  it("reads TRUE and FALSE in any case", () => {
    expect(parser("BIT").parse("true")).toEqual(accept(true));
    expect(parser("BOOL").parse("FALSE")).toEqual(accept(false));
    expect(parser("BOOL").parse("yes")).toEqual(reject("Enter TRUE or FALSE."));
  });

  it("reads decimal and 16# hex integers inside the type's range", () => {
    expect(parser("WORD").parse("16#12_34")).toEqual(accept(0x1234));
    expect(parser("INT").parse("-32769")).toEqual(reject("Out of range. Allowed: -32768..32767"));
    expect(parser("T_Percent").parse("101")).toEqual(reject("Out of range. Allowed: 0..100"));
  });

  it("reads 64-bit integers as bigint without losing digits", () => {
    expect(parser("ULINT").parse("9007199254740993")).toEqual(accept(9007199254740993n));
  });

  it("reads floats with exponents and special values", () => {
    expect(parser("REAL").parse("1.5e3")).toEqual(accept(1500));
    expect(parser("LREAL").parse("-Inf")).toEqual(accept(Number.NEGATIVE_INFINITY));
    expect(parser("LREAL").parse("-0")).toEqual(accept(-0));
  });

  it("blocks text longer than the string holds", () => {
    expect(parser("STRING(3)").parse("abcd")).toEqual(reject("Too long for STRING(3): 4 / 3"));
    expect(parser("STRING(3)").hint("ab")).toBe("len 2 / 3");
  });

  it("reads an enum member by name or any integer of its base", () => {
    expect(parser("E_Mode").parse("Auto")).toEqual(accept(2));
    expect(parser("E_Mode").parse("99")).toEqual(accept(99));
    expect(parser("E_LargeCode").parse("12345678901234567")).toEqual(accept(12345678901234567n));
  });

  it("refuses pointers and references", () => {
    expect(parser("POINTER TO UDINT").parse("0")).toEqual(reject("POINTER TO UDINT is read-only."));
  });
});
