import { describe, expect, it } from "vitest";

import { isIdentifierName, isReservedWord, propertyKey, stringLiteral } from "./identifiers.ts";

describe("isIdentifierName", () => {
  it.each(["fSpeed", "_Private", "$x", "x_1", "default", "Größe"])("accepts %s", (name) => {
    expect(isIdentifierName(name)).toBe(true);
  });

  it.each(["", "1x", "a.b", "STRING(80)", "a-b", "a b"])("rejects %s", (name) => {
    expect(isIdentifierName(name)).toBe(false);
  });
});

describe("isReservedWord", () => {
  it("flags words that cannot name a binding", () => {
    expect(isReservedWord("default")).toBe(true);
    expect(isReservedWord("interface")).toBe(true);
    expect(isReservedWord("Default")).toBe(false);
  });
});

describe("propertyKey", () => {
  it("leaves an identifier bare, reserved words included", () => {
    expect(propertyKey("fSpeed")).toBe("fSpeed");
    expect(propertyKey("default")).toBe("default");
  });

  it("quotes anything else", () => {
    expect(propertyKey("1x")).toBe(`"1x"`);
    expect(propertyKey("a.b")).toBe(`"a.b"`);
  });
});

describe("stringLiteral", () => {
  it("escapes quotes, backslashes and newlines", () => {
    const literal = stringLiteral(`say "hi"\\\n`);

    expect(literal).toBe(String.raw`"say \"hi\"\\\n"`);
  });
});
