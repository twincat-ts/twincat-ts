import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { DataType } from "../../ir/data-type.ts";
import { EnumInfo } from "../../ir/enum-info.ts";
import { Program } from "../../ir/program.ts";
import { TypeRef } from "../../ir/type-ref.ts";
import { CodeWriter } from "../code-writer.ts";
import { emitEnum } from "./emit-enum.ts";
import { TypeExpressions } from "./type-expr.ts";

const sample = readFileSync(new URL("../../../fixtures/sample.tmc", import.meta.url), "utf8");

function emitted(source: Program, name: string): string {
  const dataType = source.dataTypes.find((candidate) => candidate.name === name);
  if (dataType === undefined) {
    throw new Error(`The program has no ${name}.`);
  }

  const writer = new CodeWriter();
  emitEnum(writer, dataType, new TypeExpressions(source));
  return writer.toString();
}

function enumType(name: string, base: string, enumValues: EnumInfo[]): DataType {
  return new DataType({
    name,
    guid: undefined,
    namespace: undefined,
    bitSize: 64,
    baseType: new TypeRef({ name: base, guid: undefined, namespace: undefined, pointerDepth: 0, isReference: false }),
    extendsType: undefined,
    arrayDims: [],
    members: [],
    enumValues,
    comment: "Fault codes.",
    properties: new Map(),
  });
}

describe("emitEnum", () => {
  it("emits an as const object and the union of its values", () => {
    expect(emitted(Program.fromTmc(sample), "E_WATCHDOG_TIME_CONFIG")).toBe(
      [
        "export const E_WATCHDOG_TIME_CONFIG = {",
        "  eWATCHDOG_TIME_DISABLED: 0,",
        "  eWATCHDOG_TIME_SECONDS: 1,",
        "  eWATCHDOG_TIME_MINUTES: 2,",
        "} as const;",
        "export type E_WATCHDOG_TIME_CONFIG = (typeof E_WATCHDOG_TIME_CONFIG)[keyof typeof E_WATCHDOG_TIME_CONFIG];",
        "",
      ].join("\n"),
    );
  });

  it("emits bigint values for a 64-bit base, exactly", () => {
    const values = [new EnumInfo("Low", -1n, undefined), new EnumInfo("High", 9007199254740993n, "Above 2^53.")];
    const source = new Program([enumType("E_LargeCode", "LINT", values)], []);

    expect(emitted(source, "E_LargeCode")).toBe(
      [
        "/** Fault codes. */",
        "export const E_LargeCode = {",
        "  Low: -1n,",
        "  /** Above 2^53. */",
        "  High: 9007199254740993n,",
        "} as const;",
        "/** Fault codes. */",
        "export type E_LargeCode = (typeof E_LargeCode)[keyof typeof E_LargeCode];",
        "",
      ].join("\n"),
    );
  });

  it("emits number values for a 32-bit base", () => {
    const source = new Program([enumType("E_Mode", "BYTE", [new EnumInfo("Idle", 4n, undefined)])], []);

    expect(emitted(source, "E_Mode")).toContain("  Idle: 4,");
  });
});
