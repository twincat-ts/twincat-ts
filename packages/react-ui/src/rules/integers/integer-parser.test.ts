import { describe, expect, it } from "vitest";

import { accept, reject } from "../shared/value-parser.ts";
import { fakeTypes } from "../testing/fake-types.ts";
import { IntegerParser } from "./integer-parser.ts";
import { integerRangeOf, IntegerTypes } from "./integer-types.ts";

describe("IntegerParser", () => {
  it("writes the parsed value as a number", () => {
    const parser = new IntegerParser(IntegerTypes.UDINT);

    expect(parser.parse("4294967295")).toEqual(accept(4294967295));
    expect(parser.parse("16#1234_5678")).toEqual(accept(305419896));
  });

  it("rejects a value outside a subrange's bounds", () => {
    const range = integerRangeOf("USINT (1..6)", fakeTypes);
    if (range === undefined) {
      throw new Error("USINT (1..6) resolves in the generated output.");
    }

    const parser = new IntegerParser(range);

    expect(parser.parse("0")).toEqual(reject("Out of range. Allowed: 1..6"));
  });

  it("refuses a 64-bit type, which a number cannot hold", () => {
    expect(() => new IntegerParser(IntegerTypes.LINT)).toThrow(RangeError);
  });
});
