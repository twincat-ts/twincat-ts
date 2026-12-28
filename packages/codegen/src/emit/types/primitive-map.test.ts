import { describe, expect, it } from "vitest";

import { isUnsupportedPrimitive, parseSubrange, primitiveType, TsPrimitive } from "./primitive-map.ts";

describe("primitiveType", () => {
  it.each([
    ["BOOL", TsPrimitive.boolean],
    ["BIT", TsPrimitive.boolean],
    ["SINT", TsPrimitive.number],
    ["UDINT", TsPrimitive.number],
    ["DWORD", TsPrimitive.number],
    ["LREAL", TsPrimitive.number],
    ["TIME", TsPrimitive.number],
    ["TIME_OF_DAY", TsPrimitive.number],
    ["DATE_AND_TIME", TsPrimitive.number],
    ["OTCID", TsPrimitive.number],
    ["LINT", TsPrimitive.bigint],
    ["ULINT", TsPrimitive.bigint],
    ["LWORD", TsPrimitive.bigint],
    ["LTIME", TsPrimitive.bigint],
    ["LDT", TsPrimitive.bigint],
    ["STRING", TsPrimitive.string],
    ["STRING(80)", TsPrimitive.string],
    ["INT (0..100)", TsPrimitive.number],
    ["DINT(-5..5)", TsPrimitive.number],
    ["udint", TsPrimitive.number],
  ])("maps %s to %s", (plcName, expected) => {
    expect(primitiveType(plcName)).toBe(expected);
  });

  it.each([
    ["XINT", 64, TsPrimitive.bigint],
    ["PVOID", 64, TsPrimitive.bigint],
    ["__UXINT", 64, TsPrimitive.bigint],
    ["XWORD", 32, TsPrimitive.number],
    ["PVOID", 32, TsPrimitive.number],
    ["XINT", undefined, TsPrimitive.pointerSized],
  ] as const)("maps %s on a %s-bit target to %s", (plcName, pointerBits, expected) => {
    expect(primitiveType(plcName, pointerBits)).toBe(expected);
  });

  it("knows no struct, alias or unsupported type", () => {
    expect(primitiveType("ST_ComponentA")).toBeUndefined();
    expect(primitiveType("T_AmsPort")).toBeUndefined();
    expect(primitiveType("WSTRING(80)")).toBeUndefined();
  });
});

describe("isUnsupportedPrimitive", () => {
  it("flags WSTRING with or without a length", () => {
    expect(isUnsupportedPrimitive("WSTRING")).toBe(true);
    expect(isUnsupportedPrimitive("WSTRING(255)")).toBe(true);
  });

  it("passes every supported primitive and unknown name", () => {
    expect(isUnsupportedPrimitive("STRING(80)")).toBe(false);
    expect(isUnsupportedPrimitive("ITComObjectServer")).toBe(false);
  });
});

describe("parseSubrange", () => {
  it.each([
    ["INT (0..100)", { base: "INT", min: 0n, max: 100n }],
    ["SINT(-10..10)", { base: "SINT", min: -10n, max: 10n }],
    [" UDINT ( 0 .. 4000000000 ) ", { base: "UDINT", min: 0n, max: 4_000_000_000n }],
    ["LINT (-9223372036854775808..9223372036854775807)", { base: "LINT", min: -(2n ** 63n), max: 2n ** 63n - 1n }],
  ])("reads %s with exact bounds", (plcName, expected) => {
    expect(parseSubrange(plcName)).toEqual(expected);
  });

  it("reads no subrange from a plain or sized type", () => {
    expect(parseSubrange("INT")).toBeUndefined();
    expect(parseSubrange("STRING(80)")).toBeUndefined();
    expect(parseSubrange("T_Percent")).toBeUndefined();
  });
});
