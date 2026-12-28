import { describe, expect, it } from "vitest";

import { IntegerFormatter } from "./integer-formatter.ts";
import { IntegerTypes } from "./integer-types.ts";

describe("IntegerFormatter", () => {
  const formatter = new IntegerFormatter(IntegerTypes.SINT);

  it("shows the value in decimal", () => {
    expect(formatter.text(-128)).toBe("-128");
  });

  it("shows the bit pattern as the byte view", () => {
    expect(formatter.bytes(-128)).toBe("16#80");
    expect(formatter.bytes(-1)).toBe("16#FF");
  });

  it("shows no byte view for a value that is no integer", () => {
    expect(formatter.bytes(0.5)).toBeUndefined();
  });
});
