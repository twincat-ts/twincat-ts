import { describe, expect, it } from "vitest";

import { BoolCells } from "./bool-cells.ts";

const cells = BoolCells.bool;

describe("BoolCells", () => {
  it("prints and reads TRUE and FALSE", () => {
    expect(cells.text(true)).toBe("TRUE");
    expect(cells.parse("false")).toEqual({ ok: true, value: false });
    expect(cells.parse("1")).toEqual({ ok: true, value: true });
  });

  it("rejects any other text", () => {
    expect(cells.parse("yes").ok).toBe(false);
  });

  it("shows no check marks and fills only with FALSE", () => {
    expect(cells.fromIndex()).toBeUndefined();
    expect(cells.fills.map((fill) => fill.label)).toEqual(["Fill FALSE"]);
  });
});
