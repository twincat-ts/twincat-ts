import { describe, expect, it } from "vitest";

import { E_Color, E_LargeCode, fakeTypes } from "../testing/fake-types.ts";
import { EnumType } from "./enum-type.ts";

describe("EnumType", () => {
  it("joins the base type from codegen to the label", () => {
    const color = new EnumType("E_Color", E_Color, fakeTypes);

    expect(color.label).toBe("E_Color : INT");
    expect(color.range?.name).toBe("INT");
  });

  it("labels an enum without a known base by its name only", () => {
    const unknown = new EnumType("E_Unknown", { A: 0, B: 1 }, fakeTypes);

    expect(unknown.label).toBe("E_Unknown");
    expect(unknown.range).toBeUndefined();
    expect(unknown.carried(1n)).toBe(1);
  });

  it("lists the members in declaration order", () => {
    const names = new EnumType("E_Color", E_Color, fakeTypes).members.map((member) => member.name);

    expect(names).toEqual(["Red", "Green", "Blue"]);
  });

  it("finds a declared member and none for an undeclared value", () => {
    const color = new EnumType("E_Color", E_Color, fakeTypes);

    expect(color.memberOf(10)?.name).toBe("Blue");
    expect(color.memberOf(99)).toBeUndefined();
  });

  it("carries a 64-bit enum's values as bigint", () => {
    const large = new EnumType("E_LargeCode", E_LargeCode, fakeTypes);

    expect(large.wide).toBe(true);
    expect(large.carried(9007199254740993n)).toBe(9007199254740993n);
    expect(large.memberOf(9007199254740993n)?.name).toBe("AboveDoublePrecision");
  });
});
