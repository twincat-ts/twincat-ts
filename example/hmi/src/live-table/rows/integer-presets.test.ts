import { integerRangeOf, IntegerTypes, type Preset } from "@twincat-ts/react-ui";
import { describe, expect, it } from "vitest";

import { plcTypes } from "../../shared/plc-types.ts";
import { integerPresets } from "./integer-presets.ts";

function described(presets: readonly Preset<bigint>[]): [string, bigint][] {
  return presets.map((preset) => [preset.label, preset.value]);
}

describe("integerPresets", () => {
  it("offers the bounds, -1, 0 and the byte-order pattern on a signed type", () => {
    expect(described(integerPresets(IntegerTypes.SINT))).toEqual([
      ["Minimum", -128n],
      ["Maximum", 127n],
      ["Minus one", -1n],
      ["Zero", 0n],
      ["Byte order", 0x12n],
    ]);
  });

  it("states 0 once on an unsigned type, as its minimum", () => {
    expect(described(integerPresets(IntegerTypes.UDINT))).toEqual([
      ["Minimum", 0n],
      ["Maximum", 4294967295n],
      ["Byte order", 0x12345678n],
    ]);
  });

  it("adds 2^53 + 1 on a 64-bit type", () => {
    expect(described(integerPresets(IntegerTypes.LINT))).toContainEqual(["2^53 + 1", 9_007_199_254_740_993n]);
  });

  it("keeps only the values within a subrange", () => {
    const range = integerRangeOf("T_Percent", plcTypes);
    if (range === undefined) {
      throw new Error("T_Percent resolves in the generated output.");
    }

    expect(described(integerPresets(range))).toEqual([
      ["Minimum", 0n],
      ["Maximum", 100n],
    ]);
  });
});
