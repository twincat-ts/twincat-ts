import { describe, expect, it } from "vitest";

import { fakeTypes } from "../testing/fake-types.ts";
import { int64TypeOf, Int64Types } from "./int64-type.ts";

describe("int64TypeOf", () => {
  it("resolves the 64-bit integer and time types", () => {
    const names = ["LINT", "ULINT", "LWORD", "LTIME", "LDATE", "LDT", "LTOD"];

    expect(names.map((name) => int64TypeOf(name, fakeTypes)?.range.bits)).toEqual([64, 64, 64, 64, 64, 64, 64]);
  });

  it("resolves the full spellings the .tmc uses for LDT and LTOD", () => {
    expect(int64TypeOf("LDATE_AND_TIME", fakeTypes)).toBe(Int64Types.LDT);
    expect(int64TypeOf("LTIME_OF_DAY", fakeTypes)).toBe(Int64Types.LTOD);
  });

  it("gives only the time types a literal", () => {
    expect(Int64Types.LINT.literal).toBeUndefined();
    expect(Int64Types.LTIME.literal).toBeDefined();
  });

  it("limits LTOD to one day and LDATE to its last midnight", () => {
    expect(Int64Types.LTOD.range.max).toBe(86_399_999_999_999n);
    expect(Int64Types.LDATE.range.max).toBe(18_446_659_200_000_000_000n);
  });

  it("returns undefined for a type narrower than 64 bits", () => {
    expect(int64TypeOf("DINT", fakeTypes)).toBeUndefined();
    expect(int64TypeOf("LREAL", fakeTypes)).toBeUndefined();
  });
});
