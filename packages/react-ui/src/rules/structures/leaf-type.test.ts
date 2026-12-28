import { describe, expect, it } from "vitest";

import { fakeTypes } from "../testing/fake-types.ts";
import { LeafFamily, LeafType } from "./leaf-type.ts";

describe("LeafType.of", () => {
  it("reads elementary types with their ranges and lengths", () => {
    expect(LeafType.of("BIT", fakeTypes).family).toBe(LeafFamily.boolean);
    expect(LeafType.of("INT", fakeTypes).range).toEqual({ min: -32768n, max: 32767n });
    expect(LeafType.of("ULINT", fakeTypes).family).toBe(LeafFamily.bigInteger);
    expect(LeafType.of("STRING", fakeTypes).maxLength).toBe(80);
    expect(LeafType.of("STRING(23)", fakeTypes).maxLength).toBe(23);
  });

  it("stops TOD and DATE at their last valid value, short of the 32-bit top DT reaches", () => {
    expect(LeafType.of("TOD", fakeTypes).family).toBe(LeafFamily.integer);
    expect(LeafType.of("TOD", fakeTypes).range?.max).toBe(86_399_999n);
    expect(LeafType.of("TIME_OF_DAY", fakeTypes).range?.max).toBe(86_399_999n);
    expect(LeafType.of("DATE", fakeTypes).range?.max).toBe(4_294_944_000n);
    expect(LeafType.of("DT", fakeTypes).range?.max).toBe(4_294_967_295n);
  });

  it("resolves an alias and a subrange through the generated type details", () => {
    expect(LeafType.of("T_Speed", fakeTypes).family).toBe(LeafFamily.float);
    expect(LeafType.of("T_Percent", fakeTypes).range).toEqual({ min: 0n, max: 100n });
  });

  it("takes enum members from the generated enum object and the range from its base", () => {
    const mode = LeafType.of("E_Mode", fakeTypes);

    expect(mode.family).toBe(LeafFamily.enumeration);
    expect(mode.members.get("Auto")).toBe(2);
    expect(mode.range).toEqual({ min: 0n, max: 255n });
    expect(mode.holdsBigint).toBe(false);
    expect(LeafType.of("E_LargeCode", fakeTypes).holdsBigint).toBe(true);
  });

  it("keeps pointers and references read-only, and knows what a reference refers to", () => {
    const reference = LeafType.of("REFERENCE TO UDINT", fakeTypes);

    expect(LeafType.of("POINTER TO ST_ComponentB", fakeTypes).writable).toBe(false);
    expect(reference.writable).toBe(false);
    expect(reference.referenced?.family).toBe(LeafFamily.integer);
  });

  it("leaves an unknown type read-only", () => {
    expect(LeafType.of("OTCID", fakeTypes).writable).toBe(false);
  });
});
