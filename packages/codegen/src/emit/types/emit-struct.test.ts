import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { DataType } from "../../ir/data-type.ts";
import { Program } from "../../ir/program.ts";
import { CodeWriter } from "../code-writer.ts";
import { emitStruct } from "./emit-struct.ts";
import { TypeExpressions } from "./type-expr.ts";

const sample = readFileSync(new URL("../../../fixtures/sample.tmc", import.meta.url), "utf8");
const program = Program.fromTmc(sample);

function emitted(name: string, source: Program = program): string {
  const dataType = source.dataTypes.find((candidate) => candidate.name === name);
  if (dataType === undefined) {
    throw new Error(`The program has no ${name}.`);
  }

  const writer = new CodeWriter();
  emitStruct(writer, dataType, new TypeExpressions(source));
  return writer.toString();
}

describe("emitStruct", () => {
  it("emits EXTENDS as extends, with only the type's own members", () => {
    expect(emitted("ST_ComponentC")).toBe(
      [
        "export interface ST_ComponentC extends ST_ComponentA {",
        "  readonly TestA: number;",
        "  readonly TestB: bigint;",
        "  readonly TestC: boolean;",
        "  readonly TestD: ST_ComponentB;",
        "}",
        "",
      ].join("\n"),
    );
  });

  it("puts type and member comments in JSDoc", () => {
    const lines = emitted("ST_StandardDatatypes").split("\n");

    expect(lines.slice(0, 4)).toEqual([
      "/** Also a comment on a type */",
      "export interface ST_StandardDatatypes {",
      "  /** Test comment on BOOL type, variable TestBOOL; */",
      "  readonly TestBOOL: boolean;",
    ]);
  });

  it("emits arrays by their lower bounds", () => {
    expect(emitted("ST_ComponentE")).toContain(
      [
        "  readonly StructArray1D: readonly ST_ComponentA[];",
        "  readonly StructArray1D_StartNDX3: PlcArray<ST_ComponentA>;",
        "  readonly StructArray2D: readonly (readonly ST_ComponentA[])[];",
      ].join("\n"),
    );
  });

  it("emits a pointer as its address and a reference as its target or undefined", () => {
    const contents = emitted("ST_ComponentF");

    expect(contents).toContain("  readonly PointerToStruct: bigint;");
    expect(contents).toContain("  readonly ReferenceToStruct: ST_ComponentB | undefined;");
  });

  it("emits a type without members as an empty interface", () => {
    const empty = new DataType({
      name: "FB_Empty",
      guid: undefined,
      namespace: undefined,
      bitSize: 8,
      baseType: undefined,
      extendsType: undefined,
      arrayDims: [],
      members: [],
      enumValues: [],
      comment: undefined,
      properties: new Map(),
    });

    expect(emitted("FB_Empty", new Program([empty], []))).toBe("export interface FB_Empty {}\n");
  });
});
