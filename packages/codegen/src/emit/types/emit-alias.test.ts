import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { DataType } from "../../ir/data-type.ts";
import { Program } from "../../ir/program.ts";
import { TypeRef } from "../../ir/type-ref.ts";
import { CodeWriter } from "../code-writer.ts";
import { emitAlias } from "./emit-alias.ts";
import { TypeExpressions } from "./type-expr.ts";

const sample = readFileSync(new URL("../../../fixtures/sample.tmc", import.meta.url), "utf8");
const program = Program.fromTmc(sample);

function emitted(name: string, expressions = new TypeExpressions(program)): string {
  const dataType = program.dataTypes.find((candidate) => candidate.name === name);
  if (dataType === undefined) {
    throw new Error(`The sample has no ${name}.`);
  }

  const writer = new CodeWriter();
  emitAlias(writer, dataType, expressions);
  return writer.toString();
}

/** A hand-built data type with no members, comment or pragmas. */
function bareType(name: string, fields: Pick<DataType, "baseType" | "extendsType">): DataType {
  return new DataType({
    name,
    guid: undefined,
    namespace: undefined,
    bitSize: 16,
    arrayDims: [],
    members: [],
    enumValues: [],
    comment: undefined,
    properties: new Map(),
    ...fields,
  });
}

function ref(name: string): TypeRef {
  return new TypeRef({ name, guid: undefined, namespace: undefined, pointerDepth: 0, isReference: false });
}

describe("emitAlias", () => {
  it("aliases a library string type, with its comment", () => {
    expect(emitted("T_AmsNetID")).toBe(
      ["/** TwinCAT AMS netID address string. */", "export type T_AmsNetID = string;", ""].join("\n"),
    );
  });

  it("aliases a named array type and an alias of it", () => {
    expect(emitted("AMSNETID")).toBe("export type AMSNETID = readonly number[];\n");
    expect(emitted("T_AmsNetIdArr")).toContain("export type T_AmsNetIdArr = AMSNETID;");
  });

  it("aliases a type it cannot represent to Opaque, with a warning", () => {
    const word = bareType("T_Word", { baseType: ref("WORD"), extendsType: undefined });
    const derived = bareType("ST_Derived", { baseType: undefined, extendsType: ref("T_Word") });
    const expressions = new TypeExpressions(new Program([word, derived], []));
    const writer = new CodeWriter();

    emitAlias(writer, derived, expressions);

    expect(writer.toString()).toBe('export type ST_Derived = Opaque<"ST_Derived">;\n');
    expect(expressions.warnings.map(String)).toEqual([
      "ST_Derived is emitted as an opaque type: it extends T_Word, which is not emitted as an interface.",
    ]);
  });
});
