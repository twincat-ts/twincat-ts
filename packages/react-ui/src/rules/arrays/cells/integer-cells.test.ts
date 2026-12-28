import { describe, expect, it } from "vitest";

import { IntegerCells } from "./integer-cells.ts";

describe("IntegerCells", () => {
  it("reads decimal and 16# hex entry", () => {
    expect(IntegerCells.int.parse("-12")).toEqual({ ok: true, value: -12 });
    expect(IntegerCells.word.parse("16#FF_FF")).toEqual({ ok: true, value: 65_535 });
  });

  it("rejects a value outside the type's range inline", () => {
    expect(IntegerCells.int.parse("32768")).toEqual({ ok: false, error: "Out of range. Allowed: -32768..32767" });
    expect(IntegerCells.word.parse("-1")).toEqual({ ok: false, error: "Out of range. Allowed: 0..65535" });
  });

  it("rejects text that is not an integer", () => {
    expect(IntegerCells.dint.parse("1.5").ok).toBe(false);
    expect(IntegerCells.dint.parse("").ok).toBe(false);
  });

  it("expects each element to hold its flat index", () => {
    expect(IntegerCells.int.fromIndex(7)).toBe(7);
  });

  it("fills by flat index and with zero", () => {
    const [byIndex, zero] = IntegerCells.int.fills;

    expect(byIndex?.label).toBe("Fill flat index");
    expect(byIndex?.element(5)).toBe(5);
    expect(zero?.label).toBe("Fill zero");
    expect(zero?.element(5)).toBe(0);
  });
});
