import { describe, expect, it } from "vitest";

import { FakeLiveNode } from "../../shared/fake-live-node.ts";
import { TimeRow } from "./time-row.ts";

describe("TimeRow", () => {
  it("shows a 32-bit time as its literal and reads one back as a number", () => {
    const row = new TimeRow(new FakeLiveNode<number>("MAIN.t", "TIME"));

    expect(row.formatter.text(1500)).toBe("T#1s500ms");
    expect(row.hex.text(255)).toBe("16#0000_00FF");
    expect(row.parser.parse("T#1s500ms")).toEqual({ ok: true, value: 1500 });
  });

  it("reads a 64-bit time as a bigint", () => {
    const row = new TimeRow(new FakeLiveNode<bigint>("MAIN.lt", "LTIME"));

    expect(row.parser.parse("LTIME#1us")).toEqual({ ok: true, value: 1000n });
    expect(row.presets.every((preset) => typeof preset.value === "bigint")).toBe(true);
  });

  it("names the types the .tmc spells in full by their short names", () => {
    expect(new TimeRow(new FakeLiveNode<number>("MAIN.dt", "DATE_AND_TIME")).typeLabel).toBe("DT");
    expect(new TimeRow(new FakeLiveNode<bigint>("MAIN.ltod", "LTIME_OF_DAY")).typeLabel).toBe("LTOD");
  });

  it("throws on a type that is no time, a plain 64-bit integer included", () => {
    expect(() => new TimeRow(new FakeLiveNode<number>("MAIN.s32", "DINT"))).toThrow(TypeError);
    expect(() => new TimeRow(new FakeLiveNode<bigint>("MAIN.s64", "LINT"))).toThrow(TypeError);
  });
});
