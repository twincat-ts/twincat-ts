import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { DataType } from "../ir/data-type.ts";
import type { Member } from "../ir/member.ts";
import { parseDataTypes } from "./parse-data-types.ts";
import { readXml } from "./read-xml.ts";

const sample = readFileSync(new URL("../../fixtures/sample.tmc", import.meta.url), "utf8");
const dataTypes = parseDataTypes(readXml(sample));

function dataType(name: string, namespace?: string): DataType {
  const found = dataTypes.find((type) => type.name === name && type.namespace === namespace);
  if (found === undefined) {
    throw new Error(`The sample has no data type ${name}.`);
  }

  return found;
}

function member(typeName: string, memberName: string): Member {
  const found = dataType(typeName).members.find((candidate) => candidate.name === memberName);
  if (found === undefined) {
    throw new Error(`${typeName} has no member ${memberName}.`);
  }

  return found;
}

describe("parseDataTypes on the sample", () => {
  it("reads members in declaration order with sizes and offsets", () => {
    const componentB = dataType("ST_ComponentB");

    expect(componentB.bitSize).toBe(128);
    expect(componentB.members.map((each) => [each.name, each.bitSize, each.bitOffset])).toEqual([
      ["bActive", 8, 0],
      ["stSub", 64, 32],
      ["fActualSpeed", 32, 96],
    ]);
  });

  it("trims comments on types and members", () => {
    expect(dataType("ST_StandardDatatypes").comment).toBe("Also a comment on a type");
    expect(member("ST_ComponentA", "TestBOOL").comment).toBe("1 byte");
    expect(member("ST_ComponentC", "TestA").comment).toBeUndefined();
  });

  it("maps flag-only pragmas to true on types and members", () => {
    const standard = dataType("ST_StandardDatatypes");

    expect(standard.properties.get("MyAttributeOnType")).toBe(true);
    expect(member("ST_StandardDatatypes", "TestBOOL").properties.get("AttrPragmaOnTestBOOL")).toBe(true);
    expect(member("ST_StandardDatatypes", "TestBYTE").properties.get("AttrPragmaOnTestBYTE")).toBe(
      "BYTEPragmaValue",
    );
  });

  it("reads the base type of a derived struct", () => {
    const componentC = dataType("ST_ComponentC");

    expect(componentC.extendsType?.name).toBe("ST_ComponentA");
    expect(componentC.members[0]?.bitOffset).toBe(64);
  });

  it("reads each array dimension of a member", () => {
    const shifted = member("ST_ComponentE", "StructArray1D_StartNDX3");
    const twoDimensional = member("ST_ComponentE", "StructArray2D");

    expect(shifted.arrayDims).toEqual([expect.objectContaining({ lowerBound: 3, elements: 3 })]);
    expect(twoDimensional.arrayDims).toEqual([
      expect.objectContaining({ lowerBound: 0, elements: 3 }),
      expect.objectContaining({ lowerBound: 0, elements: 4 }),
    ]);
  });

  it("reads pointer and reference members", () => {
    const pointer = member("ST_ComponentF", "PointerToStruct").type;
    const reference = member("ST_ComponentF", "ReferenceToStruct").type;

    expect([pointer.name, pointer.pointerDepth, pointer.isReference]).toEqual(["ST_ComponentB", 1, false]);
    expect([reference.name, reference.pointerDepth, reference.isReference]).toEqual(["ST_ComponentB", 0, true]);
  });

  it("reads an array type with its element type", () => {
    const uintArray = dataType("UINTARR8");

    expect(uintArray.isArray).toBe(true);
    expect(uintArray.baseType?.name).toBe("UINT");
    expect(uintArray.arrayDims[0]?.upperBound).toBe(7);
  });

  it("reads a library enum with its enumerators and their comments", () => {
    const driveType = dataType("E_NcDriveType", "Tc2_MC2");
    const kl4xxx = driveType.enumValues.find((value) => value.name === "NcDriveType_KL4XXX");

    expect(driveType.isEnum).toBe(true);
    expect(kl4xxx?.value).toBe(5n);
    expect(kl4xxx?.comment).toMatch(/^MDP 252\/253: KL4xxx/);
  });

  it("reads enumerator names held in CDATA", () => {
    const status = dataType("EPlcPersistentStatus");

    expect(status.enumValues.map((value) => value.name)).toEqual(["PS_None", "PS_All", "PS_Partial"]);
    expect(status.guid).toBe("{302277DD-5AD1-433D-B776-5031AECC2BB4}");
  });

  it("reads a library alias with its namespace and comment", () => {
    const amsNetId = dataType("T_AmsNetID", "Tc2_System");

    expect(amsNetId.baseType?.name).toBe("STRING(23)");
    expect(amsNetId.comment).toBe("TwinCAT AMS netID address string.");
  });

  it("reads the x64 size of a target-dependent member", () => {
    const serverPointer = member("PlcAppSystemInfo", "TComSrvPtr");

    expect(serverPointer.bitSize).toBe(32);
    expect(serverPointer.x64BitSize).toBe(64);
  });

  it("reads static members without an offset", () => {
    const globals = dataType("Global_Variables", "Tc2_MC2");
    const tcMcGlobal = globals.members.find((each) => each.name === "TcMcGlobal");

    expect(globals.bitSize).toBeUndefined();
    expect(tcMcGlobal?.isStatic).toBe(true);
    expect(tcMcGlobal?.bitOffset).toBeUndefined();
  });
});

describe("parseDataTypes on edge cases", () => {
  it("reads a pointer depth above one", () => {
    const root = readXml(`<TcModuleClass><DataTypes><DataType><Name>T</Name><BitSize>64</BitSize>
      <SubItem><Name>pp</Name><Type PointerTo="2">BYTE</Type><BitSize>64</BitSize><BitOffs>0</BitOffs></SubItem>
    </DataType></DataTypes></TcModuleClass>`);

    expect(parseDataTypes(root)[0]?.members[0]?.type.pointerDepth).toBe(2);
  });

  it("reads the nesting level of an array of arrays", () => {
    const root = readXml(`<TcModuleClass><DataTypes><DataType><Name>T</Name><BitSize>96</BitSize>
      <SubItem><Name>a</Name><Type>WORD</Type><ArrayInfo Level="0"><LBound>-1</LBound><Elements>3</Elements></ArrayInfo>
        <ArrayInfo Level="1"><LBound>1</LBound><Elements>2</Elements></ArrayInfo><BitSize>96</BitSize><BitOffs>0</BitOffs></SubItem>
    </DataType></DataTypes></TcModuleClass>`);
    const dims = parseDataTypes(root)[0]?.members[0]?.arrayDims ?? [];

    expect(dims.map((dim) => [dim.lowerBound, dim.elements, dim.level])).toEqual([
      [-1, 3, 0],
      [1, 2, 1],
    ]);
  });

  it("rejects an enumerator whose value is not an integer", () => {
    const root = readXml(`<TcModuleClass><DataTypes><DataType><Name>E</Name><BitSize>16</BitSize>
      <BaseType>INT</BaseType><EnumInfo><Text>Bad</Text><Enum>1.5</Enum></EnumInfo>
    </DataType></DataTypes></TcModuleClass>`);

    expect(() => parseDataTypes(root)).toThrow(/Bad/);
  });

  it("rejects a member with no type", () => {
    const root = readXml(`<TcModuleClass><DataTypes><DataType><Name>T</Name>
      <SubItem><Name>x</Name><BitSize>8</BitSize></SubItem>
    </DataType></DataTypes></TcModuleClass>`);

    expect(() => parseDataTypes(root)).toThrow("<SubItem> has no <Type> child.");
  });
});
