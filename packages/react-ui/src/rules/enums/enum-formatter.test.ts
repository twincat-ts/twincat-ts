import { describe, expect, it } from "vitest";

import { E_Direction, E_LargeCode, fakeTypes } from "../testing/fake-types.ts";
import { EnumFormatter } from "./enum-formatter.ts";
import { EnumType } from "./enum-type.ts";

describe("EnumFormatter", () => {
  const direction = new EnumFormatter(new EnumType("E_Direction", E_Direction, fakeTypes));

  it("shows the member name and its number", () => {
    expect(direction.text(-1)).toBe("Reverse (-1)");
    expect(direction.text(1)).toBe("Forward (1)");
  });

  it("passes an undeclared value through", () => {
    expect(direction.text(99)).toBe("Undeclared (99)");
  });

  it("prints a 64-bit value to the last digit", () => {
    const large = new EnumFormatter(new EnumType("E_LargeCode", E_LargeCode, fakeTypes));

    expect(large.text(9223372036854775807n)).toBe("LintMax (9223372036854775807)");
  });
});
