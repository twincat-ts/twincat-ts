import { describe, expect, it } from "vitest";

import { StringCells } from "./string-cells.ts";

const cells = new StringCells(5);

describe("StringCells", () => {
  it("prints the text in quotes so edge spaces show", () => {
    expect(cells.text(" a ")).toBe('" a "');
    expect(cells.text("")).toBe('""');
  });

  it("cuts a long text to its first characters and its length", () => {
    expect(new StringCells(40).brief("A".repeat(30))).toBe(`"${"A".repeat(24)}…" (len 30)`);
  });

  it("accepts text up to n, including the empty string", () => {
    expect(cells.parse("abcde")).toEqual({ ok: true, value: "abcde" });
    expect(cells.parse("")).toEqual({ ok: true, value: "" });
  });

  it("blocks text longer than n instead of truncating it", () => {
    expect(cells.parse("abcdef")).toEqual({ ok: false, error: "Too long for STRING(5): len 6 / 5" });
  });

  it("shows the length against n as a hint", () => {
    expect(cells.hint("abc")).toBe("len 3 / 5");
  });

  it("shows no check marks", () => {
    expect(cells.fromIndex()).toBeUndefined();
  });
});
