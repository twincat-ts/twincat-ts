import { describe, expect, it } from "vitest";

import { FakeLiveNode } from "../../shared/fake-live-node.ts";
import { IntegerRow } from "./integer-row.ts";

describe("IntegerRow", () => {
  it("reads and offers numbers up to 32 bits", () => {
    const row = new IntegerRow(new FakeLiveNode<number>("MAIN.s16", "INT"));

    expect(row.parser.parse("-5")).toEqual({ ok: true, value: -5 });
    expect(row.presets.map((preset) => preset.value)).toEqual([-32768, 32767, -1, 0, 0x1234]);
    expect(row.hex.text(-1)).toBe("16#FFFF");
  });

  it("reads and offers bigints on 64 bits, keeping every digit", () => {
    const row = new IntegerRow(new FakeLiveNode<bigint>("MAIN.s64", "LINT"));

    expect(row.parser.parse("9007199254740993")).toEqual({ ok: true, value: 9_007_199_254_740_993n });
    expect(row.presets.every((preset) => typeof preset.value === "bigint")).toBe(true);
    expect(row.formatter.text(9_007_199_254_740_993n)).toBe("9007199254740993");
  });

  it("names an alias with its base, and a subrange by itself", () => {
    expect(new IntegerRow(new FakeLiveNode<number>("MAIN.p", "T_Percent")).typeLabel).toBe("T_Percent : INT");
    expect(new IntegerRow(new FakeLiveNode<number>("MAIN.g", "USINT (1..6)")).typeLabel).toBe("USINT (1..6)");
  });

  it("states the byte-order value in hex", () => {
    const row = new IntegerRow(new FakeLiveNode<number>("MAIN.u16", "WORD"));

    expect(row.presets.map((preset) => preset.detail(row.formatter))).toEqual(["0", "65535", "16#1234"]);
  });

  it("throws on a node whose type is no integer", () => {
    expect(() => new IntegerRow(new FakeLiveNode<number>("MAIN.speed", "LREAL"))).toThrow(TypeError);
  });
});
