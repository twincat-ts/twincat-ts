import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { ArrayDim } from "../../ir/array-dim.ts";
import { DataType } from "../../ir/data-type.ts";
import { Member } from "../../ir/member.ts";
import { Program } from "../../ir/program.ts";
import { SymbolInstance } from "../../ir/symbol-instance.ts";
import { TypeRef } from "../../ir/type-ref.ts";
import {
  arrayTypeName,
  hasSymbolAbove,
  type MemberShape,
  type NodeShape,
  plcTypeName,
  SymbolTree,
} from "./symbol-tree.ts";

const sample = readFileSync(new URL("../../../fixtures/sample.tmc", import.meta.url), "utf8");
const tree = SymbolTree.fromProgram(Program.fromTmc(sample));

function ref(name: string): TypeRef {
  return new TypeRef({ name, guid: undefined, namespace: undefined, pointerDepth: 0, isReference: false });
}

function member(name: string, type: string, isStatic = false): Member {
  return new Member({
    name,
    type: ref(type),
    bitSize: 16,
    x64BitSize: undefined,
    bitOffset: isStatic ? undefined : 0,
    isStatic,
    arrayDims: [],
    comment: undefined,
    properties: new Map(),
  });
}

function struct(name: string, members: readonly Member[]): DataType {
  return new DataType({
    name,
    guid: undefined,
    namespace: undefined,
    bitSize: 16,
    baseType: undefined,
    extendsType: undefined,
    arrayDims: [],
    members,
    enumValues: [],
    comment: undefined,
    properties: new Map(),
  });
}

function symbol(name: string, type: string, arrayDims: readonly ArrayDim[] = []): SymbolInstance {
  return new SymbolInstance({
    name,
    type: ref(type),
    bitSize: 16,
    bitOffset: 0,
    arrayDims,
    comment: undefined,
    properties: new Map(),
  });
}

function names(members: readonly MemberShape[]): string[] {
  return members.map((entry) => entry.name);
}

/** The node at the dotted member path `path`, walking struct and namespace members only. */
function nodeAt(path: string, roots: readonly MemberShape[] = tree.roots): NodeShape {
  const [first = "", ...rest] = path.split(".");
  let node = roots.find((entry) => entry.name === first)?.node;
  for (const name of rest) {
    const members = node?.kind === "struct" || node?.kind === "namespace" ? node.members : [];
    node = members.find((entry) => entry.name === name)?.node;
  }

  if (node === undefined) {
    throw new Error(`The tree has no ${path}.`);
  }

  return node;
}

describe("SymbolTree.fromProgram", () => {
  it("groups symbols into namespaces under their first segment, in .tmc order", () => {
    expect(names(tree.roots)).toEqual([
      "Global_Version",
      "Global_Variables",
      "MAIN",
      "TwinCAT_PreventOnlineChangeGvl",
      "TestGlobals",
      "TwinCAT_SystemInfoVarList",
      "LREAL_CONST",
    ]);
    expect(tree.roots.every((entry) => entry.node.kind === "namespace")).toBe(true);
  });

  it("reaches a symbol inside another symbol through that symbol only", () => {
    const main = nodeAt("MAIN");

    expect(main.kind === "namespace" && names(main.members)).toEqual(["X", "i", "MyNewTest17"]);
    expect(nodeAt("MAIN.X.Axis.NcToPlc").kind).toBe("struct");
  });

  it("gives a namespace the metadata of its program or list, when one type has that name", () => {
    expect(nodeAt("TestGlobals").meta.type).toEqual({
      name: "TestGlobals",
      comment: undefined,
      attributes: { qualified_only: true },
    });
    expect(nodeAt("Global_Variables").meta.type.attributes).toEqual({});
  });

  it("lists the members of an EXTENDS base first", () => {
    const component = nodeAt("TestGlobals.TestComponentC");

    expect(component.kind === "struct" && names(component.members)).toEqual([
      "TestBOOL",
      "TestREAL",
      "TestA",
      "TestB",
      "TestC",
      "TestD",
    ]);
  });

  it("keeps a symbol's metadata apart from its type's", () => {
    const meta = nodeAt("Global_Variables.AMSPORT_LOGGER").meta;

    expect(meta.comment).toBe("Logger");
    expect(meta.attributes).toEqual({ TcVarGlobal: true });
    expect(meta.type).toEqual({ name: "UINT", comment: undefined, attributes: {} });
  });

  it("makes an array node with the PLC's bounds and one element shape", () => {
    const array = nodeAt("TestGlobals.TestComponentE.StructArray2D");
    if (array.kind !== "array") {
      throw new Error("StructArray2D is not an array node.");
    }

    expect(array.bounds).toEqual([
      { lower: 0, upper: 2 },
      { lower: 0, upper: 3 },
    ]);
    expect(array.meta.type.name).toBe("ARRAY [0..2,0..3] OF ST_ComponentA");
    expect(array.valueType).toBe("readonly (readonly types.ST_ComponentA[])[]");
    expect(array.element.kind).toBe("struct");
    expect(array.element.meta.type.name).toBe("ST_ComponentA");
  });

  it("types a non-zero-based array as a PlcArray", () => {
    const array = nodeAt("TestGlobals.TestComponentE.StructArray1D_StartNDX3");

    expect(array.kind === "array" && array.valueType).toBe("PlcArray<types.ST_ComponentA>");
    expect(tree.expressions.usesPlcArray).toBe(true);
  });

  it("makes a pointer a leaf of its address and a reference a leaf of its target", () => {
    const pointer = nodeAt("TestGlobals.TestComponentF.PointerToStruct");
    const reference = nodeAt("TestGlobals.TestComponentF.ReferenceToStruct");

    expect(pointer.kind === "leaf" && pointer.valueType).toBe("bigint");
    expect(pointer.meta.type.name).toBe("POINTER TO ST_ComponentB");
    expect(reference.kind === "leaf" && reference.valueType).toBe("types.ST_ComponentB");
    expect(reference.meta.type.name).toBe("REFERENCE TO ST_ComponentB");
    expect(tree.warnings.map((warning) => warning.subject)).toEqual(["PlcAppSystemInfo.TComSrvPtr"]);
  });

  it("makes a union a struct node with a path for each member", () => {
    const union = nodeAt("MAIN.X.Axis.NcToPlc.StateDWord2");

    expect(union.kind === "struct" && union.valueType).toBe("types.NCTOPLC_AXIS_REF_STATE2");
    expect(union.kind === "struct" && names(union.members)).toEqual(["Value", "Flags"]);
    expect(nodeAt("MAIN.X.Axis.NcToPlc.StateDWord2.Value").meta.type.name).toBe("DWORD");
  });

  it("spells array and indirect type names as meta.type.name does", () => {
    const dims = [new ArrayDim(-1, 3, 0), new ArrayDim(1, 2, 1)];
    const pointer = new TypeRef({ name: "INT", guid: undefined, namespace: undefined, pointerDepth: 1, isReference: true });

    expect(arrayTypeName(ref("WORD"), dims)).toBe("ARRAY [-1..1] OF ARRAY [1..2] OF WORD");
    expect(plcTypeName(pointer)).toBe("REFERENCE TO POINTER TO INT");
  });

  it("finds a symbol that sits inside another symbol", () => {
    const symbols = new Set(["MAIN.X", "MAIN.Y"]);

    expect(hasSymbolAbove(["MAIN", "X", "Axis"], symbols)).toBe(true);
    expect(hasSymbolAbove(["MAIN", "X"], symbols)).toBe(false);
    expect(hasSymbolAbove(["MAIN", "Z", "Axis"], symbols)).toBe(false);
  });

  it("gives an alias of an array type its array structure and its own name", () => {
    const bytes = nodeAt("MAIN.X.Axis.DriveAddress.NetIdBytes");
    if (bytes.kind !== "array") {
      throw new Error("NetIdBytes is not an array node.");
    }

    expect(bytes.valueType).toBe("types.T_AmsNetIdArr");
    expect(bytes.meta.type.name).toBe("T_AmsNetIdArr");
    expect(bytes.bounds).toEqual([{ lower: 0, upper: 5 }]);
    expect(bytes.element.meta.type.name).toBe("BYTE");
  });

  it("skips static members", () => {
    const program = new Program(
      [struct("ST_Counter", [member("nCount", "INT"), member("nInstances", "INT", true)])],
      [symbol("MAIN.counter", "ST_Counter")],
    );
    const counter = nodeAt("MAIN.counter", SymbolTree.fromProgram(program).roots);

    expect(counter.kind === "struct" && names(counter.members)).toEqual(["nCount"]);
  });

  it("nests namespaces for a symbol whose enclosing paths are not symbols", () => {
    const program = new Program([], [symbol("Plant.Line1.nCount", "INT")]);
    const roots = SymbolTree.fromProgram(program).roots;

    expect(nodeAt("Plant", roots).kind).toBe("namespace");
    expect(nodeAt("Plant.Line1", roots).kind).toBe("namespace");
    expect(nodeAt("Plant.Line1.nCount", roots).kind).toBe("leaf");
  });

  it("throws for a symbol inside an array that is not itself a symbol", () => {
    const program = new Program([], [symbol("MAIN.aAxes[1].nCount", "INT")]);

    expect(() => SymbolTree.fromProgram(program)).toThrow("MAIN.aAxes[1].nCount sits inside an array");
  });

  it("puts a symbol array's dimensions on the node", () => {
    const program = new Program([], [symbol("GVL.aValues", "INT", [new ArrayDim(1, 4)])]);
    const values = nodeAt("GVL.aValues", SymbolTree.fromProgram(program).roots);

    expect(values.kind === "array" && values.bounds).toEqual([{ lower: 1, upper: 4 }]);
  });

  it("makes an array of arrays an array node whose element is an array node", () => {
    const dims = [new ArrayDim(-1, 3, 0), new ArrayDim(1, 2, 1)];
    const program = new Program([], [symbol("GVL.aNested", "WORD", dims)]);
    const nested = nodeAt("GVL.aNested", SymbolTree.fromProgram(program).roots);
    if (nested.kind !== "array") {
      throw new Error("GVL.aNested is not an array node.");
    }

    expect(nested.bounds).toEqual([{ lower: -1, upper: 1 }]);
    expect(nested.meta.type.name).toBe("ARRAY [-1..1] OF ARRAY [1..2] OF WORD");
    expect(nested.valueType).toBe("PlcArray<PlcArray<number>>");
    expect(nested.element.kind === "array" && nested.element.bounds).toEqual([{ lower: 1, upper: 2 }]);
  });
});
