import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { ArrayDim } from "../../ir/array-dim.ts";
import { DataType } from "../../ir/data-type.ts";
import { Member } from "../../ir/member.ts";
import { Program } from "../../ir/program.ts";
import { TypeRef } from "../../ir/type-ref.ts";
import { DeclarationKind, TypeExpressions } from "./type-expr.ts";

const sample = readFileSync(new URL("../../../fixtures/sample.tmc", import.meta.url), "utf8");
const program = Program.fromTmc(sample);

function ref(name: string, fields: Partial<ConstructorParameters<typeof TypeRef>[0]> = {}): TypeRef {
  return new TypeRef({ name, guid: undefined, namespace: undefined, pointerDepth: 0, isReference: false, ...fields });
}

function dataType(name: string, fields: Partial<ConstructorParameters<typeof DataType>[0]> = {}): DataType {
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
    ...fields,
  });
}

function member(name: string, type: TypeRef, bitOffset: number, bitSize: number): Member {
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
  });
}

function declared(name: string, namespace?: string): DataType {
  const found = program.dataTypes.find((type) => type.name === name && type.namespace === namespace);
  if (found === undefined) {
    throw new Error(`The sample has no ${name}.`);
  }

  return found;
}

describe("TypeExpressions.declaredName", () => {
  const expressions = new TypeExpressions(program);

  it("keeps a unique PLC name", () => {
    expect(expressions.declaredName(declared("ST_ComponentA"))).toBe("ST_ComponentA");
  });

  it("prefixes library types that share a name with their namespace", () => {
    expect(expressions.declaredName(declared("Global_Variables", "Tc2_MC2"))).toBe("Tc2_MC2_Global_Variables");
    expect(expressions.declaredName(declared("Global_Variables", "Tc2_System"))).toBe("Tc2_System_Global_Variables");
  });

  it("numbers types that share a name and a namespace, in GUID order", () => {
    const [first, second] = program.dataTypes.filter((type) => type.name === "NCTOPLC_AXIS_REF_OPMODE");

    expect(first?.guid).toBe("{6EF49753-C72C-4F50-AA44-3C7498E76CFE}");
    expect(expressions.declaredName(second ?? declared("missing"))).toBe("MC_NCTOPLC_AXIS_REF_OPMODE");
    expect(expressions.declaredName(first ?? declared("missing"))).toBe("MC_NCTOPLC_AXIS_REF_OPMODE_2");
  });

  it("leaves a shared name to the type without a namespace", () => {
    const user = dataType("Global_Variables");
    const library = dataType("Global_Variables", { namespace: "Tc2_System" });
    const names = new TypeExpressions(new Program([library, user], []));

    expect(names.declaredName(user)).toBe("Global_Variables");
    expect(names.declaredName(library)).toBe("Tc2_System_Global_Variables");
  });

  it("makes reserved and invalid names into valid, unshadowing ones", () => {
    const types = ["Opaque", "PlcArray", "default", "string", "My Type", "3D"].map((name) => dataType(name));
    const names = new TypeExpressions(new Program(types, []));

    expect(types.map((type) => names.declaredName(type))).toEqual([
      "Opaque_",
      "PlcArray_",
      "default_",
      "string_",
      "My_Type",
      "_3D",
    ]);
  });

  it("throws for a data type of another program", () => {
    expect(() => expressions.declaredName(dataType("Stranger"))).toThrow("not a data type of this program");
  });
});

describe("TypeExpressions.kindOf", () => {
  const expressions = new TypeExpressions(program);

  it.each([
    ["ST_ComponentC", DeclarationKind.interface],
    ["FB_Axis", DeclarationKind.interface],
    ["MAIN", DeclarationKind.interface],
    ["EPlcPersistentStatus", DeclarationKind.enum],
    ["UINTARR8", DeclarationKind.alias],
    ["NCTOPLC_AXIS_REF_STATE2", DeclarationKind.interface],
  ])("declares %s as %s", (name, kind) => {
    const type = program.dataTypes.find((candidate) => candidate.name === name) ?? dataType("missing");

    expect(expressions.kindOf(type)).toBe(kind);
  });

  it("declares a library alias as an alias", () => {
    expect(expressions.kindOf(declared("T_AmsPort", "Tc2_System"))).toBe(DeclarationKind.alias);
  });

  it("inlines an anonymous array type", () => {
    const anonymous = dataType("ARRAY [0..3] OF INT", { baseType: ref("INT"), arrayDims: [new ArrayDim(0, 4)] });
    const names = new TypeExpressions(new Program([anonymous], []));

    expect(names.kindOf(anonymous)).toBe(DeclarationKind.inline);
    expect(names.valueType(ref("ARRAY [0..3] OF INT"), [new ArrayDim(1, 2)], "X.y")).toBe(
      "PlcArray<readonly number[]>",
    );
  });

  it("makes a struct opaque when it extends a type that is not an interface", () => {
    const word = dataType("T_Word", { baseType: ref("WORD") });
    const derived = dataType("ST_Derived", { extendsType: ref("T_Word") });
    const names = new TypeExpressions(new Program([word, derived], []));

    expect(names.kindOf(word)).toBe(DeclarationKind.alias);
    expect(names.kindOf(derived)).toBe(DeclarationKind.opaque);
    expect(names.aliasTarget(derived)).toBe('Opaque<"ST_Derived">');
    expect(names.warnings.map(String)).toEqual([
      "ST_Derived is emitted as an opaque type: it extends T_Word, which is not emitted as an interface.",
    ]);
  });

  it("declares a union as an interface of its members, without a warning", () => {
    const union = dataType("U_Word", { members: [member("w", ref("WORD"), 0, 16), member("b", ref("BYTE"), 0, 8)] });
    const overlapping = dataType("ST_Odd", { members: [member("w", ref("WORD"), 0, 16), member("b", ref("BYTE"), 8, 8)] });
    const names = new TypeExpressions(new Program([union, overlapping], []));

    expect(names.kindOf(union)).toBe(DeclarationKind.interface);
    expect(names.kindOf(overlapping)).toBe(DeclarationKind.interface);
    expect(names.warnings).toEqual([]);
  });

  it("does not count adjacent bits as overlapping", () => {
    const bits = dataType("ST_Bits", {
      members: [member("a", ref("BIT"), 0, 1), member("b", ref("BIT"), 1, 1), member("c", ref("BYTE"), 8, 8)],
    });

    expect(new TypeExpressions(new Program([bits], [])).kindOf(bits)).toBe(DeclarationKind.interface);
  });
});

describe("TypeExpressions.valueType", () => {
  it("maps a primitive and a declared type", () => {
    const expressions = new TypeExpressions(program);

    expect(expressions.valueType(ref("LREAL"), [], "X.y")).toBe("number");
    expect(expressions.valueType(ref("ST_ComponentA"), [], "X.y")).toBe("ST_ComponentA");
  });

  it("nests zero-based dimensions as readonly arrays, outermost first", () => {
    const expressions = new TypeExpressions(program);
    const dims = [new ArrayDim(0, 3), new ArrayDim(0, 4)];

    expect(expressions.valueType(ref("ST_ComponentA"), dims, "X.y")).toBe("readonly (readonly ST_ComponentA[])[]");
    expect(expressions.usesPlcArray).toBe(false);
  });

  it("wraps any non-zero lower bound in one PlcArray", () => {
    const expressions = new TypeExpressions(program);
    const dims = [new ArrayDim(0, 3), new ArrayDim(-2, 4)];

    expect(expressions.valueType(ref("BOOL"), dims, "X.y")).toBe("PlcArray<boolean>");
    expect(expressions.usesPlcArray).toBe(true);
  });

  it("nests an array of arrays one level at a time", () => {
    const expressions = new TypeExpressions(program);
    const offset = [new ArrayDim(-1, 3, 0), new ArrayDim(1, 2, 1)];
    const zeroBased = [new ArrayDim(0, 3, 0), new ArrayDim(0, 4, 1)];
    const mixed = [new ArrayDim(1, 2, 0), new ArrayDim(0, 4, 1)];

    expect(expressions.valueType(ref("WORD"), offset, "X.y")).toBe("PlcArray<PlcArray<number>>");
    expect(expressions.valueType(ref("INT"), zeroBased, "X.y")).toBe("readonly (readonly number[])[]");
    expect(expressions.valueType(ref("INT"), mixed, "X.y")).toBe("PlcArray<readonly number[]>");
  });

  it("parenthesizes a union element", () => {
    const expressions = new TypeExpressions(new Program([], []));

    expect(expressions.valueType(ref("XINT"), [new ArrayDim(0, 2)], "X.y")).toBe("readonly (number | bigint)[]");
  });

  it("sizes a pointer-sized integer by the target", () => {
    const x64 = new TypeExpressions(new Program([], [], "TwinCAT OS (x64)"));
    const x86 = new TypeExpressions(new Program([], [], "TwinCAT RT (x86)"));

    expect(x64.valueType(ref("PVOID"), [], "X.y")).toBe("bigint");
    expect(x86.valueType(ref("PVOID"), [], "X.y")).toBe("number");
  });

  it("types a pointer as its address, sized by the target, without a warning", () => {
    const x64 = new TypeExpressions(new Program([], [], "TwinCAT OS (x64)"));
    const x86 = new TypeExpressions(new Program([], [], "TwinCAT RT (x86)"));
    const unknown = new TypeExpressions(new Program([], []));
    const pointer = ref("ST_ComponentB", { pointerDepth: 2 });

    expect(x64.valueType(pointer, [], "X.y")).toBe("bigint");
    expect(x86.valueType(pointer, [], "X.y")).toBe("number");
    expect(unknown.valueType(pointer, [], "X.y")).toBe("number | bigint");
    expect([...x64.warnings, ...x86.warnings, ...unknown.warnings]).toEqual([]);
  });

  it("types a reference member as its target or undefined, and a reference path as its target", () => {
    const expressions = new TypeExpressions(program, { qualifier: "types" });
    const reference = ref("ST_ComponentB", { isReference: true });
    const toPointer = ref("BYTE", { isReference: true, pointerDepth: 1 });

    expect(expressions.valueType(reference, [], "X.y")).toBe("types.ST_ComponentB | undefined");
    expect(expressions.pathType(reference, [], "X.y")).toBe("types.ST_ComponentB");
    expect(expressions.pathType(ref("UDINT", { isReference: true }), [], "X.y")).toBe("number");
    expect(expressions.valueType(toPointer, [], "X.y")).toBe("bigint | undefined");
    expect(expressions.usesOpaque).toBe(false);
  });

  it("parenthesizes a reference member that is an array element", () => {
    const expressions = new TypeExpressions(program);
    const reference = ref("INT", { isReference: true });

    expect(expressions.valueType(reference, [new ArrayDim(0, 2)], "X.y")).toBe("readonly (number | undefined)[]");
    expect(expressions.pathType(reference, [new ArrayDim(0, 2)], "X.y")).toBe("readonly number[]");
  });

  it.each([
    [ref("WSTRING(80)"), "WSTRING(80)", "WSTRING(80) is not supported."],
    [ref("ITComObjectServer"), "ITComObjectServer", "the .tmc does not define ITComObjectServer."],
  ])("makes %o opaque with a warning", (typeRef, plcType, reason) => {
    const expressions = new TypeExpressions(program);

    expect(expressions.valueType(typeRef, [], "X.y")).toBe(`Opaque<"${plcType}">`);
    expect(expressions.usesOpaque).toBe(true);
    expect(expressions.warnings.map((warning) => [warning.subject, warning.reason])).toEqual([["X.y", reason]]);
  });

  it("qualifies declared names and Opaque, but not PlcArray", () => {
    const expressions = new TypeExpressions(program, { qualifier: "types" });

    expect(expressions.valueType(ref("ST_ComponentA"), [new ArrayDim(3, 3)], "X.y")).toBe(
      "PlcArray<types.ST_ComponentA>",
    );
    expect(expressions.valueType(ref("WSTRING(80)"), [], "X.y")).toBe('types.Opaque<"WSTRING(80)">');
  });
});

describe("TypeExpressions.aliasTarget", () => {
  const expressions = new TypeExpressions(program);

  it("spells out an alias and a named array type", () => {
    expect(expressions.aliasTarget(declared("T_AmsNetID", "Tc2_System"))).toBe("string");
    expect(expressions.aliasTarget(declared("UINTARR8"))).toBe("readonly number[]");
  });

  it("throws for an interface", () => {
    expect(() => expressions.aliasTarget(declared("ST_ComponentA"))).toThrow("declared as an interface");
  });
});
