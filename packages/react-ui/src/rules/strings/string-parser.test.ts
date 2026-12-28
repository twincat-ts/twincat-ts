import { describe, expect, it } from "vitest";

import { FakeLiveNode } from "../testing/fake-live-node.ts";
import { TypeTable } from "../shared/type-table.ts";
import { StringParser } from "./string-parser.ts";
import { StringType } from "./string-type.ts";

/** A parser for a string node typed `typeName`. */
function parserOf(typeName: string): StringParser {
  const type = StringType.of(new FakeLiveNode<string>("TestGlobals.TestStrings.Length10", typeName).meta, TypeTable.empty);
  if (type === undefined) {
    throw new Error(`${typeName} is a string type.`);
  }

  return new StringParser(type);
}

describe("StringParser", () => {
  const parser = parserOf("STRING(10)");

  it("accepts a text up to n as typed, spaces included", () => {
    expect(parser.parse(" 0123456 ")).toEqual({ ok: true, value: " 0123456 " });
    expect(parser.parse("")).toEqual({ ok: true, value: "" });
  });

  it("blocks a text longer than n instead of cutting it, leaving the type to the type column", () => {
    expect(parser.parse("0123456789X")).toEqual({ ok: false, error: "Too long: typed 11 / 10" });
  });

  it("states how much fits while nothing is typed", () => {
    expect(parser.placeholder).toBe("Up to 10 characters");
    expect(parserOf("STRING(1)").placeholder).toBe("Up to 1 character");
  });

  it("blocks a zero character", () => {
    expect(parser.parse("a\0b").ok).toBe(false);
  });

  it("shows the typed length against n", () => {
    expect(parser.hint("abc")).toBe("Typed 3 / 10");
  });

  it("shows no length while nothing is typed, so the row states one length only", () => {
    expect(parser.hint("")).toBeUndefined();
  });
});
