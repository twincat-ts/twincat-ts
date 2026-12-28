import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { ArrayDim } from "../ir/array-dim.ts";
import { DataType } from "../ir/data-type.ts";
import { Member } from "../ir/member.ts";
import { Program } from "../ir/program.ts";
import { SymbolInstance } from "../ir/symbol-instance.ts";
import { TypeRef } from "../ir/type-ref.ts";
import { flattenProgram } from "./flatten.ts";
import type { LeafTable } from "./leaf-table.ts";

const sample = readFileSync(new URL("../../fixtures/sample.tmc", import.meta.url), "utf8");
const sampleTable = flattenProgram(Program.fromTmc(sample));

function ref(name: string, pointerDepth = 0, isReference = false): TypeRef {
  return new TypeRef({ name, guid: undefined, namespace: undefined, pointerDepth, isReference });
}

function member(name: string, type: TypeRef, bitSize: number, bitOffset: number | undefined, extra: Partial<Member> = {}): Member {
  return new Member({
    name,
    type,
    bitSize,
    x64BitSize: undefined,
    bitOffset,
    isStatic: false,
    arrayDims: [],
    comment: undefined,
    properties: new Map(),
    ...extra,
  });
}

function dataType(name: string, extra: Partial<DataType>): DataType {
  return new DataType({
    name,
    guid: undefined,
    namespace: undefined,
    bitSize: undefined,
    baseType: undefined,
    extendsType: undefined,
    arrayDims: [],
    members: [],
    enumValues: [],
    comment: undefined,
    properties: new Map(),
    ...extra,
  });
}

function symbol(name: string, type: TypeRef, bitSize: number, arrayDims: ArrayDim[] = []): SymbolInstance {
  return new SymbolInstance({
    name,
    type,
    bitSize,
    bitOffset: 1000,
    arrayDims,
    comment: undefined,
    properties: new Map(),
  });
}

function lines(table: LeafTable): string[] {
  return table.leaves.map((leaf) => `${String(leaf.bitOffset)} ${String(leaf.bitSize)} ${leaf.path}: ${leaf.type}`);
}

describe("flattenProgram on the sample", () => {
  it("matches the snapshot", () => {
    expect(sampleTable.toText()).toMatchSnapshot();
  });

  it("finds no overlaps", () => {
    expect(sampleTable.overlaps().map(String)).toEqual([]);
  });

  it("lets the members of a library union share bits", () => {
    const value = sampleTable.get("MAIN.X.Axis.NcToPlc.StateDWord2.Value");
    const flag = sampleTable.get("MAIN.X.Axis.NcToPlc.StateDWord2.Flags.AvoidingCollision");

    expect(flag?.bitOffset).toBe(value?.bitOffset);
  });

  it("sizes an interface member for the x64 target", () => {
    expect(sampleTable.get("TwinCAT_SystemInfoVarList._AppInfo.TComSrvPtr")?.bitSize).toBe(64);
  });

  it("names pointers and references without following them", () => {
    expect(sampleTable.get("TestGlobals.TestComponentF.PointerToStruct")?.type).toBe("POINTER TO ST_ComponentB");
    expect(sampleTable.get("TestGlobals.TestComponentF.ReferenceToStruct")?.type).toBe("REFERENCE TO ST_ComponentB");
  });

  it("keeps an alias's own name when it ends in a primitive", () => {
    expect(sampleTable.get("Global_Variables.TcMcGlobal.NCNETID_TCMC")?.type).toBe("T_AmsNetID");
  });
});

describe("flattenProgram", () => {
  it("expands a multi-dimensional array with the right-most index fastest", () => {
    const dims = [new ArrayDim(1, 2), new ArrayDim(-1, 2)];
    const table = flattenProgram(new Program([], [symbol("GVL.m", ref("INT"), 64, dims)]));

    expect(lines(table)).toEqual([
      "1000 16 GVL.m[1,-1]: INT",
      "1016 16 GVL.m[1,0]: INT",
      "1032 16 GVL.m[2,-1]: INT",
      "1048 16 GVL.m[2,0]: INT",
    ]);
  });

  it("expands an array of arrays as nested brackets", () => {
    const dims = [new ArrayDim(-1, 2, 0), new ArrayDim(1, 2, 1)];
    const table = flattenProgram(new Program([], [symbol("GVL.n", ref("WORD"), 64, dims)]));

    expect(lines(table)).toEqual([
      "1000 16 GVL.n[-1][1]: WORD",
      "1016 16 GVL.n[-1][2]: WORD",
      "1032 16 GVL.n[0][1]: WORD",
      "1048 16 GVL.n[0][2]: WORD",
    ]);
  });

  it("counts a 64-bit ARM target as 64-bit", () => {
    const pointer = member("itf", ref("I_Thing"), 32, 0, { x64BitSize: 64 });
    const fb = dataType("FB_Holder", { members: [pointer] });
    const program = new Program([fb], [symbol("MAIN.fb", ref("FB_Holder"), 64)], "TwinCAT OS (ARMV8-A)");

    expect(flattenProgram(program).get("MAIN.fb.itf")?.bitSize).toBe(64);
  });

  it("expands an array type of an array type as nested brackets", () => {
    const row = dataType("T_Row", { baseType: ref("BYTE"), arrayDims: [new ArrayDim(0, 2)] });
    const grid = dataType("T_Grid", { baseType: ref("T_Row"), arrayDims: [new ArrayDim(1, 2)] });
    const table = flattenProgram(new Program([row, grid], [symbol("GVL.g", ref("T_Grid"), 32)]));

    expect(table.leaves.map((leaf) => leaf.path)).toEqual(["GVL.g[1][0]", "GVL.g[1][1]", "GVL.g[2][0]", "GVL.g[2][1]"]);
  });

  it("places the members of every base type first", () => {
    const base = dataType("FB_Base", { members: [member("a", ref("INT"), 16, 64)] });
    const middle = dataType("FB_Middle", { extendsType: ref("FB_Base"), members: [member("b", ref("INT"), 16, 80)] });
    const top = dataType("FB_Top", { extendsType: ref("FB_Middle"), members: [member("c", ref("INT"), 16, 96)] });
    const table = flattenProgram(new Program([base, middle, top], [symbol("MAIN.fb", ref("FB_Top"), 128)]));

    expect(lines(table)).toEqual(["1064 16 MAIN.fb.a: INT", "1080 16 MAIN.fb.b: INT", "1096 16 MAIN.fb.c: INT"]);
  });

  it("skips static members", () => {
    const counter = member("count", ref("UDINT"), 32, undefined, { isStatic: true });
    const fb = dataType("FB_Counter", { members: [counter, member("n", ref("INT"), 16, 64)] });
    const table = flattenProgram(new Program([fb], [symbol("MAIN.fb", ref("FB_Counter"), 128)]));

    expect(table.leaves.map((leaf) => leaf.path)).toEqual(["MAIN.fb.n"]);
  });

  it("throws on a non-static member without an offset", () => {
    const broken = dataType("ST_Broken", { members: [member("n", ref("INT"), 16, undefined)] });
    const program = new Program([broken], [symbol("GVL.s", ref("ST_Broken"), 16)]);

    expect(() => flattenProgram(program)).toThrow(/ST_Broken\.n is not static but has no BitOffs/);
  });

  it("throws when an array's bits do not split evenly into elements", () => {
    const program = new Program([], [symbol("GVL.arr", ref("INT"), 50, [new ArrayDim(0, 3)])]);

    expect(() => flattenProgram(program)).toThrow(/GVL\.arr has 50 bits for 3 elements/);
  });

  it("marks the members of a union so they may share bits", () => {
    const bytes = member("bytes", ref("BYTE"), 16, 0, { arrayDims: [new ArrayDim(0, 2)] });
    const union = dataType("U_Word", { members: [member("word", ref("WORD"), 16, 0), bytes] });
    const table = flattenProgram(new Program([union], [symbol("GVL.u", ref("U_Word"), 16)]));

    expect(table.get("GVL.u.bytes[1]")?.unionBranches).toEqual([{ union: "GVL.u", member: "bytes" }]);
    expect(table.overlaps()).toEqual([]);
  });

  it("uses the base bit size of an interface off an x64 target", () => {
    const pointer = member("itf", ref("I_Thing"), 32, 0, { x64BitSize: 64 });
    const fb = dataType("FB_Holder", { members: [pointer] });
    const symbols = [symbol("MAIN.fb", ref("FB_Holder"), 64)];

    expect(flattenProgram(new Program([fb], symbols, "TwinCAT RT (x86)")).get("MAIN.fb.itf")?.bitSize).toBe(32);
    expect(flattenProgram(new Program([fb], symbols, "TwinCAT RT (x64)")).get("MAIN.fb.itf")?.bitSize).toBe(64);
  });

  it("writes nested pointer depths in full", () => {
    const fb = dataType("FB_Holder", { members: [member("pp", ref("INT", 2), 64, 0)] });
    const table = flattenProgram(new Program([fb], [symbol("MAIN.fb", ref("FB_Holder"), 64)]));

    expect(table.get("MAIN.fb.pp")?.type).toBe("POINTER TO POINTER TO INT");
  });
});
