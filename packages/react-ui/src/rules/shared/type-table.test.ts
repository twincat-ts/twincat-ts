import { describe, expect, it } from "vitest";

import { type GeneratedTypes, TypeTable } from "./type-table.ts";

const generated = {
  typeInfo: { E_Mode: { base: "BYTE" }, T_Percent: { base: "USINT", min: 0, max: 100 } },
  E_Mode: { Off: 0, Auto: 2 },
  T_Percent: { note: "no enum" },
} as GeneratedTypes;

const table = new TypeTable(generated);

describe("TypeTable", () => {
  it("reads a type's details and base by name", () => {
    expect(table.detail("T_Percent")).toEqual({ base: "USINT", min: 0, max: 100 });
    expect(table.baseOf("E_Mode")).toBe("BYTE");
  });

  it("knows nothing about an elementary type or an inherited object key", () => {
    expect(table.detail("INT")).toBeUndefined();
    expect(table.baseOf("constructor")).toBeUndefined();
    expect(TypeTable.empty.detail("E_Mode")).toBeUndefined();
  });

  it("reads enum members only from an object of numbers", () => {
    const members = table.enumMembers("E_Mode");

    expect(members?.get("Auto")).toBe(2);
    expect(table.enumMembers("T_Percent")).toBeUndefined();
    expect(table.enumMembers("missing")).toBeUndefined();
  });
});
