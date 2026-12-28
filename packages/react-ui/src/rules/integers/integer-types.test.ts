import { describe, expect, it } from "vitest";

import { fakeTypes } from "../testing/fake-types.ts";
import { integerRangeOf } from "./integer-types.ts";

describe("integerRangeOf", () => {
  it("resolves an elementary type", () => {
    const range = integerRangeOf("WORD", fakeTypes);

    expect([range?.min, range?.max, range?.bits]).toEqual([0n, 65535n, 16]);
  });

  it("resolves a subrange alias to its base width and its own bounds", () => {
    const range = integerRangeOf("T_Percent", fakeTypes);

    expect([range?.name, range?.min, range?.max, range?.bits, range?.signed]).toEqual(["T_Percent", 0n, 100n, 16, true]);
  });

  it("resolves an inline subrange by its spelled type name", () => {
    const range = integerRangeOf("UDINT (0..4000000000)", fakeTypes);

    expect([range?.min, range?.max, range?.bits]).toEqual([0n, 4000000000n, 32]);
  });

  it("resolves an alias without bounds to its base range under its own name", () => {
    const range = integerRangeOf("T_AmsPort", fakeTypes);

    expect([range?.name, range?.min, range?.max]).toEqual(["T_AmsPort", 0n, 65535n]);
  });

  it("returns undefined for a type that is no integer", () => {
    expect(integerRangeOf("T_Speed", fakeTypes)).toBeUndefined();
    expect(integerRangeOf("STRING(80)", fakeTypes)).toBeUndefined();
  });
});
