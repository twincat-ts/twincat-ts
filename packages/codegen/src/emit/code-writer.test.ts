import { describe, expect, it } from "vitest";

import { CodeWriter } from "./code-writer.ts";

describe("CodeWriter", () => {
  it("indents block bodies and closes them", () => {
    const writer = new CodeWriter();

    writer.block("export interface ST_Axis {", () => {
      writer.line("readonly fSpeed: number;");
      writer.block("readonly stSub: {", () => writer.line("readonly bOk: boolean;"), "};");
    });

    const expected = [
      "export interface ST_Axis {",
      "  readonly fSpeed: number;",
      "  readonly stSub: {",
      "    readonly bOk: boolean;",
      "  };",
      "}",
      "",
    ];
    expect(writer.toString()).toBe(expected.join("\n"));
  });

  it("never writes a leading or doubled blank line", () => {
    const writer = new CodeWriter();

    writer.blank().line("a").blank().blank().line("b");

    expect(writer.toString()).toBe("a\n\nb\n");
  });

  it("writes a one-line comment as a one-line JSDoc", () => {
    const writer = new CodeWriter();

    writer.docComment("  Conveyor speed setpoint ");

    expect(writer.toString()).toBe("/** Conveyor speed setpoint */\n");
  });

  it("writes a multi-line comment as a JSDoc block", () => {
    const writer = new CodeWriter();

    writer.block("{", () => writer.docComment("First line\r\n\r\n  Second line"));

    expect(writer.toString()).toBe("{\n  /**\n   * First line\n   *\n   * Second line\n   */\n}\n");
  });

  it("skips an empty or missing comment", () => {
    const writer = new CodeWriter();

    writer.docComment(undefined).docComment("   ").line("x");

    expect(writer.toString()).toBe("x\n");
  });

  it("keeps a comment from closing the JSDoc early", () => {
    const writer = new CodeWriter();

    writer.docComment("a */ b");

    expect(writer.toString()).toBe("/** a *\\/ b */\n");
  });
});
