import { describe, expect, it } from "vitest";

import { ArrayDim } from "../../ir/array-dim.ts";
import { DataType } from "../../ir/data-type.ts";
import { EnumInfo } from "../../ir/enum-info.ts";
import { Program } from "../../ir/program.ts";
import { TypeRef } from "../../ir/type-ref.ts";
import { CodeWriter } from "../code-writer.ts";
import { emitTypeInfo, TypeInfo } from "./emit-type-info.ts";
import { TypeExpressions, typeInfoExportName } from "./type-expr.ts";

interface TypeShape {
  readonly base?: string;
  readonly pointerDepth?: number;
  readonly namespace?: string;
  readonly enumValues?: EnumInfo[];
  readonly arrayDims?: ArrayDim[];
}

function dataType(name: string, shape: TypeShape = {}): DataType {
  const baseType =
    shape.base === undefined
      ? undefined
      : new TypeRef({
          name: shape.base,
          guid: undefined,
          namespace: undefined,
          pointerDepth: shape.pointerDepth ?? 0,
          isReference: false,
        });
  return new DataType({
    name,
    guid: undefined,
    namespace: shape.namespace,
    bitSize: 16,
    baseType,
    extendsType: undefined,
    arrayDims: shape.arrayDims ?? [],
    members: [],
    enumValues: shape.enumValues ?? [],
    comment: undefined,
    properties: new Map(),
  });
}

const colors = [new EnumInfo("Red", 0n, undefined), new EnumInfo("Green", 1n, undefined)];

/** The type-info export of `dataTypes` on a 64-bit target. */
function emitted(dataTypes: DataType[]): string {
  const program = new Program(dataTypes, [], "TwinCAT RT (x64)");
  const writer = new CodeWriter();
  emitTypeInfo(writer, dataTypes, new TypeExpressions(program));
  return writer.toString();
}

/** The entry lines of `contents`, without the doc comment and the export's braces. */
function entries(contents: string): string[] {
  return contents.split("\n").filter((line) => line.startsWith("  "));
}

describe("TypeInfo", () => {
  it("reads a subrange's base and bounds from its spelling", () => {
    const info = TypeInfo.spelled("INT (0..100)", 64);

    expect(info.base).toBe("INT");
    expect(info.bounds).toEqual({ min: 0n, max: 100n });
    expect(info.toLiteral()).toBe('{ base: "INT", min: 0, max: 100 }');
  });

  it("writes the bounds of a 64-bit subrange as bigint", () => {
    const info = TypeInfo.spelled("LINT (-9223372036854775808..9223372036854775807)", 64);

    expect(info.toLiteral()).toBe('{ base: "LINT", min: -9223372036854775808n, max: 9223372036854775807n }');
  });

  it("takes any other type as its own base, without bounds", () => {
    expect(TypeInfo.spelled("STRING(32)", 64).toLiteral()).toBe('{ base: "STRING(32)" }');
  });
});

describe("emitTypeInfo", () => {
  it("exports an empty object when no type has info", () => {
    expect(emitted([])).toContain(`export const ${typeInfoExportName} = {} as const;`);
  });

  it("renames a PLC type named like the export, so the two never collide", () => {
    const clash = dataType(typeInfoExportName, { base: "INT", enumValues: colors });
    const expressions = new TypeExpressions(new Program([clash], []));

    expect(expressions.declaredName(clash)).toBe(`${typeInfoExportName}_`);
  });

  it("gives every enum its base type, INT when it states none", () => {
    const contents = emitted([
      dataType("E_Mode", { base: "BYTE", enumValues: colors }),
      dataType("E_Color", { enumValues: colors }),
    ]);

    expect(entries(contents)).toEqual(['  E_Color: { base: "INT" },', '  E_Mode: { base: "BYTE" },']);
  });

  it("gives every alias its base type and a subrange alias its bounds", () => {
    const contents = emitted([
      dataType("T_Speed", { base: "LREAL" }),
      dataType("T_Percent", { base: "INT (0..100)" }),
      dataType("T_Ticks", { base: "ULINT (0..18446744073709551615)" }),
    ]);

    expect(entries(contents)).toEqual([
      '  T_Percent: { base: "INT", min: 0, max: 100 },',
      '  T_Speed: { base: "LREAL" },',
      '  T_Ticks: { base: "ULINT", min: 0n, max: 18446744073709551615n },',
    ]);
  });

  it("keys an inline subrange by the name members spell it with", () => {
    const contents = emitted([dataType("SINT (-10..10)", { base: "SINT" })]);

    expect(entries(contents)).toEqual(['  "SINT (-10..10)": { base: "SINT", min: -10, max: 10 },']);
  });

  it("leaves out structs, array types, anonymous arrays and pointer aliases", () => {
    const contents = emitted([
      dataType("ST_Axis"),
      dataType("T_Vector3", { base: "LREAL", arrayDims: [new ArrayDim(0, 3)] }),
      dataType("ARRAY [0..3] OF INT", { base: "INT", arrayDims: [new ArrayDim(0, 4)] }),
      dataType("T_Handle", { base: "UDINT", pointerDepth: 1 }),
    ]);

    expect(entries(contents)).toEqual([]);
  });

  it("keeps a name its types share only when they share one info", () => {
    const contents = emitted([
      dataType("E_Same", { base: "INT", enumValues: colors }),
      dataType("E_Same", { base: "INT", namespace: "Lib", enumValues: colors }),
      dataType("E_Split", { base: "INT", enumValues: colors }),
      dataType("E_Split", { base: "DINT", namespace: "Lib", enumValues: colors }),
      dataType("T_Shadowed", { base: "INT" }),
      dataType("T_Shadowed", { namespace: "Lib" }),
    ]);

    expect(entries(contents)).toEqual(['  E_Same: { base: "INT" },']);
  });
});
