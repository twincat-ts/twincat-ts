import { LayoutKind, type ProgramLayout, StringEncoding } from "@twincat-ts/protocol";
import { describe, expect, it } from "vitest";

import { CodecError } from "./base-coders.ts";
import { ArrayShape, LayoutTable } from "./layout-table.ts";
import { examplePlcLayout } from "./example-plc-layout.ts";

const table = new LayoutTable(examplePlcLayout);

/** The type name and byte size `path` resolves to. */
function resolved(path: string): [string, number] {
  const { type, byteSize } = table.resolve(path);
  return [type.name, byteSize];
}

describe("LayoutTable.resolve", () => {
  it("resolves a root symbol to its type", () => {
    expect(resolved("MAIN.i")).toEqual(["UDINT", 4]);
    expect(resolved("TestGlobals.TestStandardDatatypes")).toEqual(["ST_StandardDatatypes", 144]);
    expect(resolved("TestGlobals.lastUpdate")).toEqual(["DINT", 4]);
  });

  it("resolves through members, inherited ones included", () => {
    expect(resolved("TestGlobals.TestComponentB.stSub.TestREAL")).toEqual(["REAL", 4]);
    expect(resolved("TestGlobals.TestComponentC.TestBOOL")).toEqual(["BOOL", 1]);
    expect(resolved("MAIN.LinearAxis.Axis")).toEqual(["AXIS_REF", 1136]);
    expect(resolved("TestGlobals.TestShadowedNames.value")).toEqual(["DINT", 4]);
  });

  it("gives a lone BIT one byte", () => {
    expect(resolved("TestGlobals.TestBits.Bit8")).toEqual(["BIT", 1]);
  });

  it("resolves PLC indices, with zero, positive and negative lower bounds", () => {
    expect(resolved("TestGlobals.TestComponentD.TestArrayDINT[6]")).toEqual(["DINT", 4]);
    expect(resolved("TestGlobals.TestComponentE.StructArray1D_StartNDX3[3].TestREAL")).toEqual(["REAL", 4]);
    expect(resolved("TestGlobals.TestArrays.Negative[-5]")).toEqual(["DINT", 4]);
    expect(resolved("TestGlobals.TestArrays.Structs[-2]")).toEqual(["ST_ComponentA", 8]);
  });

  it("resolves multi-dimensional indices and arrays of arrays", () => {
    expect(resolved("TestGlobals.TestArrays.Grid[2,1,4]")).toEqual(["INT", 2]);
    expect(resolved("MAIN.Matrix[3,3]")).toEqual(["LREAL", 8]);
    expect(resolved("TestGlobals.TestArrays.Nested[2]")).toEqual(["ARRAY [0..3] OF INT", 8]);
    expect(resolved("TestGlobals.TestArrays.NestedOffset[-1][2]")).toEqual(["WORD", 2]);
  });

  it("indexes an alias of an array", () => {
    expect(resolved("TestGlobals.TestAliases.Position[2]")).toEqual(["LREAL", 8]);
    expect(resolved("TestGlobals.TestAliases.Speeds[1]")).toEqual(["T_Speed", 8]);
  });

  it("resolves a REFERENCE TO to its target, on its own path and through it", () => {
    expect(resolved("MAIN.CycleReference")).toEqual(["UDINT", 4]);
    expect(resolved("MAIN.ComponentReference")).toEqual(["ST_ComponentB", 16]);
    expect(resolved("MAIN.ComponentReference.stSub.TestBOOL")).toEqual(["BOOL", 1]);
    expect(resolved("TestGlobals.TestComponentF.ReferenceToStruct")).toEqual(["ST_ComponentB", 16]);
  });

  it("resolves a POINTER TO to its address", () => {
    expect(resolved("MAIN.RecipePointer")).toEqual(["POINTER TO ST_ComponentD", 8]);
  });

  it.each([
    ["TestGlobals.TestArrays.Negative[6]", "TestGlobals.TestArrays.Negative[6]: index 6 is outside -5..5."],
    ["TestGlobals.TestArrays.Negative[-6]", "TestGlobals.TestArrays.Negative[-6]: index -6 is outside -5..5."],
    ["TestGlobals.TestArrays.Grid[1,0]", "TestGlobals.TestArrays.Grid[1,0]: the array has 3 dimensions, not 2."],
    ["TestGlobals.TestComponentA.Missing", "TestGlobals.TestComponentA.Missing: ST_ComponentA has no member Missing."],
    ["TestGlobals.TestComponentA[0]", "TestGlobals.TestComponentA[0]: ST_ComponentA is not an array."],
    ["MAIN.i.x", "MAIN.i.x: UDINT has no members."],
    ["MAIN.RecipePointer.TestINT", "MAIN.RecipePointer.TestINT: POINTER TO ST_ComponentD has no members."],
    ["MAIN.nothing", "MAIN.nothing: no root symbol of the layout table starts this path."],
    ["MAIN..i", 'MAIN..i: Unexpected character at 5 in "MAIN..i".'],
  ])("rejects %s, naming the path", (path, message) => {
    expect(() => table.resolve(path)).toThrow(message);
  });

  it("rejects a type the table does not hold", () => {
    const broken: ProgramLayout = { types: {}, symbols: { "MAIN.x": "ST_Gone" } };

    expect(() => new LayoutTable(broken).resolve("MAIN.x")).toThrow("MAIN.x: the layout table has no type ST_Gone.");
  });

  it("takes a platform-sized type's width from its row, and rejects a root symbol that has none", () => {
    const platform: ProgramLayout = {
      types: {
        ST_Handle: {
          kind: LayoutKind.struct,
          bitSize: 64,
          members: [{ name: "h", bitOffset: 0, bitSize: 64, type: "PVOID" }],
          hash: "",
        },
      },
      symbols: { "MAIN.handle": "ST_Handle", "MAIN.raw": "XINT" },
    };
    const platformTable = new LayoutTable(platform);

    expect(platformTable.resolve("MAIN.handle.h").byteSize).toBe(8);
    expect(() => platformTable.resolve("MAIN.raw")).toThrow(CodecError);
  });
});

describe("LayoutTable member encodings", () => {
  const textLayout: ProgramLayout = {
    types: {
      "STRING(20)": { kind: LayoutKind.string, bitSize: 168, length: 20, encoding: StringEncoding.windows1252, hash: "" },
      T_Name: { kind: LayoutKind.alias, bitSize: 168, baseType: "STRING(20)", hash: "" },
      "ARRAY [0..1] OF STRING(20)": {
        kind: LayoutKind.array,
        bitSize: 336,
        elementType: "STRING(20)",
        elementBitSize: 168,
        dimensions: [{ lower: 0, length: 2 }],
        hash: "",
      },
      ST_Text: {
        kind: LayoutKind.struct,
        bitSize: 840,
        members: [
          { name: "plain", bitOffset: 0, bitSize: 168, type: "STRING(20)" },
          { name: "utf8", bitOffset: 168, bitSize: 168, type: "STRING(20)", encoding: StringEncoding.utf8 },
          { name: "alias", bitOffset: 336, bitSize: 168, type: "T_Name", encoding: StringEncoding.utf8 },
          { name: "names", bitOffset: 504, bitSize: 336, type: "ARRAY [0..1] OF STRING(20)", encoding: StringEncoding.utf8 },
        ],
        hash: "",
      },
    },
    symbols: { "MAIN.text": "ST_Text" },
  };
  const textTable = new LayoutTable(textLayout);

  it("carries a member row's encoding to the member's type, through aliases and array elements", () => {
    const alias = textTable.resolve("MAIN.text.alias").type;

    expect(textTable.resolve("MAIN.text.utf8").type.encoding).toBe(StringEncoding.utf8);
    expect(textTable.unwrap(alias, "MAIN.text.alias")).toMatchObject({ name: "STRING(20)", encoding: StringEncoding.utf8 });
    expect(textTable.resolve("MAIN.text.names[0]").type).toMatchObject({ name: "STRING(20)", encoding: StringEncoding.utf8 });
  });

  it("leaves the encoding off a member row that sets none", () => {
    expect(textTable.resolve("MAIN.text.plain").type.encoding).toBeUndefined();
    expect(textTable.resolve("MAIN.text").type.encoding).toBeUndefined();
  });
});

describe("LayoutTable.writeTarget", () => {
  it("writes a struct member on its own path", () => {
    const target = table.writeTarget("TestGlobals.TestBits.Bit8");

    expect(target.path).toBe("TestGlobals.TestBits.Bit8");
    expect(target.byteSize).toBe(1);
    expect(target.valueBitOffset).toBe(0);
  });

  it("widens a union member's path to the union", () => {
    const target = table.writeTarget("TestGlobals.TestUnion.Low");

    expect(target.path).toBe("TestGlobals.TestUnion");
    expect(target.type.name).toBe("U_Register");
    expect(target.byteSize).toBe(4);
    expect(target.valueType.name).toBe("WORD");
    expect(target.valueBitOffset).toBe(0);
  });

  it("widens a path inside a union member to the union, keeping the value's offset", () => {
    const target = table.writeTarget("MAIN.Registers[1].Bytes[2]");

    expect(target.path).toBe("MAIN.Registers[1]");
    expect(target.byteSize).toBe(4);
    expect(target.valueType.name).toBe("BYTE");
    expect(target.valueBitOffset).toBe(16);
  });

  it("leaves a whole union on its own path", () => {
    expect(table.writeTarget("TestGlobals.TestUnion").path).toBe("TestGlobals.TestUnion");
  });
});

describe("ArrayShape", () => {
  const grid = examplePlcLayout.types["ARRAY [1..2,-1..1,3..4] OF INT"];
  if (grid?.kind !== LayoutKind.array) {
    throw new Error("Expected the Grid array layout.");
  }

  const shape = new ArrayShape(grid);

  it("counts every element and lists each dimension's length", () => {
    expect(shape.count).toBe(12);
    expect(shape.lengths).toEqual([2, 3, 2]);
  });

  it("changes the right-most index fastest", () => {
    expect(shape.flatIndex([1, -1, 3], "g")).toBe(0);
    expect(shape.flatIndex([1, -1, 4], "g")).toBe(1);
    expect(shape.flatIndex([1, 0, 3], "g")).toBe(2);
    expect(shape.flatIndex([2, 1, 4], "g")).toBe(11);
  });

  it("names each element by its PLC indices", () => {
    expect(shape.elementPath("g", 0)).toBe("g[1,-1,3]");
    expect(shape.elementPath("g", 7)).toBe("g[2,-1,4]");
    expect(shape.elementPath("g", 11)).toBe("g[2,1,4]");
  });
});
