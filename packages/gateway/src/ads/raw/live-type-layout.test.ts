import { type LayoutEntry, LayoutKind, StringEncoding, TypeHasher, type TypeLayout } from "@twincat-ts/protocol";
import { describe, expect, it } from "vitest";

import { layout as generated } from "../../../test/live/example-plc/layout.ts";
import { exampleDataTypes } from "./fixtures/example-data-types.ts";
import { type DataTypeDeclaration, joinNamespace, LiveTypeLayouts } from "./live-type-layout.ts";

const layouts = new LiveTypeLayouts(exampleDataTypes);

/** Types of the example strings case, which the recorded declarations and codegen's layout both hold. */
const stringTypes = ["ST_Strings", "T_Utf8Name", "STRING(1)", "STRING(10)", "STRING(20)", "STRING(80)", "STRING(81)", "STRING(255)", "STRING(1000)"];

/** `ST_Aliases` and every type it holds, written from `ExamplePlc.tmc`. */
const tmcAliases: Record<string, TypeLayout> = {
  ST_Aliases: {
    kind: LayoutKind.struct,
    bitSize: 768,
    members: [
      { name: "Speed", bitOffset: 0, bitSize: 64, type: "T_Speed" },
      { name: "Name", bitOffset: 64, bitSize: 264, type: "T_Name" },
      { name: "Position", bitOffset: 384, bitSize: 192, type: "T_Vector3" },
      { name: "Speeds", bitOffset: 576, bitSize: 192, type: "ARRAY [1..3] OF T_Speed" },
    ],
  },
  T_Speed: { kind: LayoutKind.alias, bitSize: 64, baseType: "LREAL" },
  T_Name: { kind: LayoutKind.alias, bitSize: 264, baseType: "STRING(32)" },
  "STRING(32)": { kind: LayoutKind.string, bitSize: 264, length: 32, encoding: StringEncoding.windows1252 },
  T_Vector3: {
    kind: LayoutKind.array,
    bitSize: 192,
    elementType: "LREAL",
    elementBitSize: 64,
    dimensions: [{ lower: 0, length: 3 }],
  },
  "ARRAY [1..3] OF T_Speed": {
    kind: LayoutKind.array,
    bitSize: 192,
    elementType: "T_Speed",
    elementBitSize: 64,
    dimensions: [{ lower: 1, length: 3 }],
  },
};

/** A one-level declaration with the defaults of a byte-sized data type. */
function declaration(fields: Partial<DataTypeDeclaration> & Pick<DataTypeDeclaration, "name">): DataTypeDeclaration {
  return { type: "", size: 1, offset: 0, flags: 1, adsDataType: 65, arrayInfos: [], attributes: [], subItems: [], ...fields };
}

describe("joinNamespace", () => {
  it("drops a library namespace wherever a type name holds one", () => {
    expect(joinNamespace("Tc2_MC2.AXIS_REF")).toBe("AXIS_REF");
    expect(joinNamespace("ARRAY [0..1] OF Tc2_MC2.AXIS_REF")).toBe("ARRAY [0..1] OF AXIS_REF");
    expect(joinNamespace("REFERENCE TO MC.PLCTONC_AXIS_REF")).toBe("REFERENCE TO PLCTONC_AXIS_REF");
  });

  it("leaves array bounds and subranges alone", () => {
    expect(joinNamespace("ARRAY [-1..1] OF ARRAY [1..2] OF WORD")).toBe("ARRAY [-1..1] OF ARRAY [1..2] OF WORD");
    expect(joinNamespace("DINT (-100000..100000)")).toBe("DINT (-100000..100000)");
  });
});

describe("LiveTypeLayouts", () => {
  it("joins a library type with the .tmc's name, members included", () => {
    const axis = layouts.get("AXIS_REF");

    expect(layouts.get("Tc2_MC2.AXIS_REF")).toEqual(axis);
    expect(axis).toEqual({
      kind: LayoutKind.struct,
      bitSize: 9088,
      members: [
        { name: "PlcToNc", bitOffset: 64, bitSize: 1024, type: "PLCTONC_AXIS_REF" },
        { name: "NcToPlc", bitOffset: 1088, bitSize: 2048, type: "NCTOPLC_AXIS_REF" },
        { name: "ADS", bitOffset: 3136, bitSize: 224, type: "ST_AdsAddress" },
        { name: "Status", bitOffset: 3392, bitSize: 768, type: "ST_AxisStatus" },
        { name: "DriveAddress", bitOffset: 4160, bitSize: 672, type: "ST_DriveAddress" },
        { name: "_internal", bitOffset: 4832, bitSize: 160, type: "_InternalAxisRefData" },
        { name: "Storage", bitOffset: 4992, bitSize: 4096, type: "ARRAY [0..127] OF DWORD" },
      ],
    });
  });

  it("reaches a type held under another library namespace by its joined name", () => {
    expect(layouts.get("PLCTONC_AXIS_REF")?.kind).toBe(LayoutKind.struct);
    expect(layouts.get("plctonc_axis_ref")).toEqual(layouts.get("PLCTONC_AXIS_REF"));
  });

  it("gives elementary types and unknown names no layout", () => {
    expect(layouts.get("INT")).toBeUndefined();
    expect(layouts.get("BOOL")).toBeUndefined();
    expect(layouts.get("BIT")).toBeUndefined();
    expect(layouts.get("ST_Missing")).toBeUndefined();
  });

  it("reads OTCID as elementary, though ADS reports it as an alias of UDINT", () => {
    const otcid = declaration({ name: "OTCID", type: "UDINT", size: 4, adsDataType: 19 });
    const objectId = declaration({ name: "ObjectId", type: "OTCID", size: 4, flags: 2, adsDataType: 19 });
    const cycle = declaration({ name: "Cycle", type: "UDINT", size: 4, offset: 4, flags: 2, adsDataType: 19 });
    const task = declaration({ name: "ST_TaskId", size: 8, subItems: [objectId, cycle] });
    const declared = new LiveTypeLayouts([otcid, task]);
    const tmc: Record<string, TypeLayout> = {
      ST_TaskId: {
        kind: LayoutKind.struct,
        bitSize: 64,
        members: [
          { name: "ObjectId", bitOffset: 0, bitSize: 32, type: "OTCID" },
          { name: "Cycle", bitOffset: 32, bitSize: 32, type: "UDINT" },
        ],
      },
    };

    const live: Record<string, TypeLayout> = {};
    for (const name of ["ST_TaskId", "OTCID", "UDINT"]) {
      const layout = declared.get(name);
      if (layout !== undefined) {
        live[name] = layout;
      }
    }

    expect(declared.get("OTCID")).toBeUndefined();
    expect(live).toEqual(tmc);
    expect(new TypeHasher(live).hash("ST_TaskId")).toBe(new TypeHasher(tmc).hash("ST_TaskId"));
  });

  it("places BIT members by bit and other members by byte", () => {
    const bits = layouts.get("ST_Bits");
    if (bits?.kind !== LayoutKind.struct) {
      throw new Error("Expected a struct layout.");
    }

    expect(bits.bitSize).toBe(48);
    expect(bits.members.slice(9, 12)).toEqual([
      { name: "Bit9", bitOffset: 9, bitSize: 1, type: "BIT" },
      { name: "Separator", bitOffset: 16, bitSize: 8, type: "BYTE" },
      { name: "Bit10", bitOffset: 24, bitSize: 1, type: "BIT" },
    ]);
  });

  it("reads a type whose members all start at offset 0 as a union", () => {
    expect(layouts.get("U_Register")).toEqual({
      kind: LayoutKind.union,
      bitSize: 32,
      members: [
        { name: "Low", bitOffset: 0, bitSize: 16, type: "WORD" },
        { name: "Raw", bitOffset: 0, bitSize: 32, type: "DWORD" },
        { name: "Value", bitOffset: 0, bitSize: 32, type: "REAL" },
        { name: "Bytes", bitOffset: 0, bitSize: 32, type: "ARRAY [0..3] OF BYTE" },
        { name: "Words", bitOffset: 0, bitSize: 32, type: "ARRAY [0..1] OF WORD" },
      ],
    });
  });

  it("keeps a function block's inherited members first, after its vtable pointer", () => {
    const axis = layouts.get("FB_LinearAxis");
    if (axis?.kind !== LayoutKind.struct) {
      throw new Error("Expected a struct layout.");
    }

    expect(axis.members[0]).toEqual({ name: "Axis", bitOffset: 64, bitSize: 9088, type: "AXIS_REF" });
    expect(axis.members.map(({ name }) => name)).toEqual([
      "Axis",
      "Enable",
      "Velocity",
      "Busy",
      "Position",
      "Mode",
      "Cycles",
    ]);
  });

  it("reads arrays with their PLC bounds, outermost first", () => {
    expect(layouts.get("ARRAY [1..2,-1..1,3..4] OF INT")).toEqual({
      kind: LayoutKind.array,
      bitSize: 192,
      elementType: "INT",
      elementBitSize: 16,
      dimensions: [
        { lower: 1, length: 2 },
        { lower: -1, length: 3 },
        { lower: 3, length: 2 },
      ],
    });
    expect(layouts.get("ARRAY [0..2] OF ARRAY [0..3] OF INT")).toMatchObject({
      elementType: "ARRAY [0..3] OF INT",
      elementBitSize: 64,
      dimensions: [{ lower: 0, length: 3 }],
    });
    expect(layouts.get("T_Vector3")).toMatchObject({ kind: LayoutKind.array, elementType: "LREAL" });
  });

  it("reads enums, aliases and subranges as their base type", () => {
    expect(layouts.get("E_Mode")).toEqual({ kind: LayoutKind.alias, bitSize: 8, baseType: "BYTE" });
    expect(layouts.get("E_LargeCode")).toEqual({ kind: LayoutKind.alias, bitSize: 64, baseType: "LINT" });
    expect(layouts.get("T_Speed")).toEqual({ kind: LayoutKind.alias, bitSize: 64, baseType: "LREAL" });
    expect(layouts.get("T_Percent")).toEqual({ kind: LayoutKind.alias, bitSize: 16, baseType: "INT (0..100)" });
    expect(layouts.get("USINT (1..6)")).toEqual({ kind: LayoutKind.alias, bitSize: 8, baseType: "USINT" });
    expect(layouts.get("T_Name")).toEqual({ kind: LayoutKind.alias, bitSize: 264, baseType: "STRING(32)" });
  });

  it("reads strings with their length and code page", () => {
    const utf8 = declaration({
      name: "STRING(10)",
      size: 11,
      adsDataType: 30,
      attributes: [{ name: "TcEncoding", value: "UTF-8" }],
    });
    const wide = declaration({ name: "WSTRING(10)", size: 22, adsDataType: 31 });
    const strings = new LiveTypeLayouts([utf8, wide]);

    expect(layouts.get("STRING(20)")).toEqual({
      kind: LayoutKind.string,
      bitSize: 168,
      length: 20,
      encoding: StringEncoding.windows1252,
    });
    expect(strings.get("STRING(10)")).toMatchObject({ length: 10, encoding: StringEncoding.utf8 });
    expect(strings.get("WSTRING(10)")).toMatchObject({ length: 10, encoding: StringEncoding.utf16 });
  });

  it("puts a STRING member's UTF-8 pragma on its row and ignores the pragma on an alias type", () => {
    const strings = layouts.get("ST_Strings");
    const rows = strings?.kind === LayoutKind.struct ? strings.members : [];

    expect(layouts.get("T_Utf8Name")).toEqual({ kind: LayoutKind.alias, bitSize: 168, baseType: "STRING(20)" });
    expect(rows.find((row) => row.name === "Utf8Member")).toMatchObject({ type: "STRING(20)", encoding: StringEncoding.utf8 });
    expect(rows.find((row) => row.name === "Utf8Alias")).not.toHaveProperty("encoding");
  });

  it("leaves the encoding off a member that holds no STRING, whatever its pragma", () => {
    const utf8 = [{ name: "TcEncoding", value: "UTF-8" }];
    const count = declaration({ name: "Count", type: "INT", size: 2, adsDataType: 2, attributes: utf8 });
    const holder = new LiveTypeLayouts([declaration({ name: "ST_Holder", size: 2, subItems: [count] })]);

    expect(holder.get("ST_Holder")).toEqual({
      kind: LayoutKind.struct,
      bitSize: 16,
      members: [{ name: "Count", bitOffset: 0, bitSize: 16, type: "INT" }],
    });
  });

  it("lays the strings case out and hashes it as codegen does", () => {
    const live: Record<string, TypeLayout> = {};
    for (const name of stringTypes) {
      const found = layouts.get(name);
      if (found !== undefined) {
        live[name] = found;
      }
    }

    const hasher = new TypeHasher(live);
    const entries = Object.entries(live).map(([name, found]): [string, LayoutEntry] => [name, { ...found, hash: hasher.hash(name) }]);
    const emitted = stringTypes.map((name) => [name, generated.types[name as keyof typeof generated.types]]);

    expect(Object.fromEntries(entries)).toEqual(Object.fromEntries(emitted));
  });

  it("reads pointers and references as an address with its target", () => {
    expect(layouts.get("POINTER TO ST_ComponentB")).toEqual({
      kind: LayoutKind.pointer,
      bitSize: 64,
      target: "ST_ComponentB",
      reference: false,
    });
    expect(layouts.get("REFERENCE TO ST_ComponentB")).toMatchObject({ reference: true, target: "ST_ComponentB" });
    expect(layouts.get("ST_ComponentF")).toMatchObject({
      members: [
        { name: "PointerToStruct", bitOffset: 0, bitSize: 64, type: "POINTER TO ST_ComponentB" },
        { name: "ReferenceToStruct", bitOffset: 64, bitSize: 64, type: "REFERENCE TO ST_ComponentB" },
      ],
    });
  });

  it("reads an interface as opaque bytes", () => {
    expect(layouts.get("ITComObjectServer")).toEqual({ kind: LayoutKind.opaque, bitSize: 64 });
  });

  it("leaves static members and properties out", () => {
    const placed = declaration({ name: "Value", type: "INT", size: 2, flags: 2 });
    const statics = declaration({ name: "Count", type: "INT", size: 2, flags: 0x20002 });
    const property = declaration({ name: "Speed", type: "LREAL", size: 8, flags: 0x42 });
    const holder = declaration({ name: "FB_Holder", size: 2, subItems: [placed, statics, property] });

    const layout = new LiveTypeLayouts([holder]).get("FB_Holder");

    expect(layout).toEqual({
      kind: LayoutKind.struct,
      bitSize: 16,
      members: [{ name: "Value", bitOffset: 0, bitSize: 16, type: "INT" }],
    });
  });

  it("hashes like the layouts the .tmc gives for the same types", () => {
    const live: Record<string, TypeLayout> = {};
    for (const name of Object.keys(tmcAliases)) {
      const layout = layouts.get(name);
      if (layout !== undefined) {
        live[name] = layout;
      }
    }

    expect(live).toEqual(tmcAliases);
    expect(new TypeHasher(live).hash("ST_Aliases")).toBe(new TypeHasher(tmcAliases).hash("ST_Aliases"));
  });
});

describe("LiveTypeLayouts.read", () => {
  it("reads the PLC's declarations one level deep", async () => {
    const requests: boolean[] = [];
    const source = {
      getDataTypes: (buildFullTypes: boolean) => {
        requests.push(buildFullTypes);
        return Promise.resolve({ t_speed: exampleDataTypes.find(({ name }) => name === "T_Speed") ?? declaration({ name: "" }) });
      },
    };

    const read = await LiveTypeLayouts.read(source);

    expect(requests).toEqual([false]);
    expect(read.get("T_Speed")).toEqual({ kind: LayoutKind.alias, bitSize: 64, baseType: "LREAL" });
  });
});
