import { describe, expect, it } from "vitest";

import { CodeWriter } from "../code-writer.ts";
import { EmitWarning, emitOpaqueHelper, OpaqueTypes } from "./opaque.ts";

describe("EmitWarning", () => {
  it("reads as one sentence naming the subject and the reason", () => {
    const warning = new EmitWarning("ST_ComponentF.PointerToStruct", "POINTER TO ST_ComponentB is not supported.");

    expect(warning.toString()).toBe(
      "ST_ComponentF.PointerToStruct is emitted as an opaque type: POINTER TO ST_ComponentB is not supported.",
    );
  });
});

describe("OpaqueTypes", () => {
  it("starts unused, with no warnings", () => {
    const opaque = new OpaqueTypes();

    expect(opaque.isUsed).toBe(false);
    expect(opaque.warnings).toEqual([]);
  });

  it("brands the PLC type name and records a warning", () => {
    const opaque = new OpaqueTypes();

    const expression = opaque.expression("U_Register", "U_Register", "it is a UNION.");

    expect(expression).toBe('Opaque<"U_Register">');
    expect(opaque.isUsed).toBe(true);
    expect(opaque.warnings).toEqual([new EmitWarning("U_Register", "it is a UNION.")]);
  });

  it("records a repeated subject and reason once", () => {
    const opaque = new OpaqueTypes();

    opaque.expression("POINTER TO BYTE", "FB.p", "POINTER TO BYTE is not supported.");
    opaque.expression("POINTER TO BYTE", "FB.p", "POINTER TO BYTE is not supported.");
    opaque.expression("POINTER TO BYTE", "FB.q", "POINTER TO BYTE is not supported.");

    expect(opaque.warnings.map((warning) => warning.subject)).toEqual(["FB.p", "FB.q"]);
  });

  it("refers to the helper through a qualifier", () => {
    const opaque = new OpaqueTypes("types.Opaque");

    expect(opaque.expression("X", "X", "reason.")).toBe('types.Opaque<"X">');
  });
});

describe("emitOpaqueHelper", () => {
  it("declares the brand and the exported helper type", () => {
    const writer = new CodeWriter();

    emitOpaqueHelper(writer);

    const lines = writer.toString().split("\n");
    expect(lines[0]).toBe("declare const opaque: unique symbol;");
    expect(lines.at(-2)).toBe(
      "export type Opaque<PlcType extends string> = Uint8Array & { readonly [opaque]: PlcType };",
    );
  });
});
