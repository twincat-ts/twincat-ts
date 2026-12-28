import { describe, expect, expectTypeOf, it } from "vitest";

import { LayoutKind, type ProgramLayout, StringEncoding, type TypeLayout } from "./type-layout.ts";

const program: ProgramLayout = {
  types: {
    ST_Motor: {
      kind: LayoutKind.struct,
      bitSize: 128,
      members: [
        { name: "bEnable", bitOffset: 0, bitSize: 8, type: "BOOL" },
        { name: "fSpeed", bitOffset: 64, bitSize: 64, type: "LREAL" },
      ],
      hash: "0000000000000000",
    },
    "STRING(80)": {
      kind: LayoutKind.string,
      bitSize: 648,
      length: 80,
      encoding: StringEncoding.windows1252,
      hash: "0000000000000000",
    },
  },
  symbols: { "MAIN.stMotor": "ST_Motor", "MAIN.sName": "STRING(80)" },
};

describe("LayoutKind", () => {
  it("spells one kind per row of the layout table", () => {
    expect(Object.values(LayoutKind)).toEqual(["struct", "union", "array", "alias", "string", "pointer", "opaque"]);
  });
});

describe("StringEncoding", () => {
  it("spells TextDecoder labels", () => {
    for (const encoding of Object.values(StringEncoding)) {
      expect(new TextDecoder(encoding).encoding).toBe(encoding);
    }
  });
});

describe("ProgramLayout", () => {
  it("names each root symbol's entry", () => {
    const motorType = program.symbols["MAIN.stMotor"] ?? "";

    expect(program.types[motorType]?.kind).toBe(LayoutKind.struct);
  });

  it("narrows a layout on its kind", () => {
    const layout: TypeLayout | undefined = program.types["STRING(80)"];
    if (layout?.kind !== LayoutKind.string) {
      throw new Error("Expected a string layout.");
    }

    expectTypeOf(layout.encoding).toEqualTypeOf<StringEncoding>();
    expect(layout.length).toBe(80);
  });
});
