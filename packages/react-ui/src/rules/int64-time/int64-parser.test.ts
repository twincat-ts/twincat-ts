import { describe, expect, it } from "vitest";

import { accept, reject } from "../shared/value-parser.ts";
import { Int64Parser } from "./int64-parser.ts";
import { Int64Types } from "./int64-type.ts";

describe("Int64Parser", () => {
  it("reads a value past 2^53 without losing a digit", () => {
    const parser = new Int64Parser(Int64Types.LINT);

    expect(parser.parse("9007199254740993")).toEqual(accept(9_007_199_254_740_993n));
    expect(parser.parse("-9223372036854775808")).toEqual(accept(-(2n ** 63n)));
  });

  it("reads 16# hex as the 64-bit pattern", () => {
    const parser = new Int64Parser(Int64Types.LINT);

    expect(parser.parse("16#FFFF_FFFF_FFFF_FFFF")).toEqual(accept(-1n));
  });

  it("rejects a value past the type's bounds", () => {
    const parser = new Int64Parser(Int64Types.ULINT);

    expect(parser.parse("18446744073709551616")).toEqual(
      reject("Out of range. Allowed: 0..18446744073709551615"),
    );
    expect(parser.parse("-1").ok).toBe(false);
  });

  it("rejects a time of day past one day", () => {
    const parser = new Int64Parser(Int64Types.LTOD);

    expect(parser.parse("86400000000000")).toEqual(reject("Out of range. Allowed: 0..86399999999999"));
  });

  it("rejects malformed entry", () => {
    const parser = new Int64Parser(Int64Types.LWORD);

    expect(parser.parse("9.007e15").ok).toBe(false);
  });
});
