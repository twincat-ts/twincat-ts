import { describe, expect, it } from "vitest";

import { FakeLiveNode } from "../../shared/fake-live-node.ts";
import { FloatRow } from "./float-row.ts";

describe("FloatRow", () => {
  it("labels a plain float with its type name", () => {
    const row = new FloatRow(new FakeLiveNode<number>("TestGlobals.TestStandardDatatypes.TestREAL", "REAL"));

    expect(row.typeLabel).toBe("REAL");
  });

  it("labels an alias with its base type", () => {
    const row = new FloatRow(new FakeLiveNode<number>("TestGlobals.TestAliases.Speed", "T_Speed"));

    expect(row.typeLabel).toBe("T_Speed : LREAL");
  });

  it("offers the special values with the width's own limits", () => {
    const row = new FloatRow(new FakeLiveNode<number>("TestGlobals.TestStandardDatatypes.TestREAL", "REAL"));
    const labels = row.presets.map((preset) => preset.label);
    const subnormal = row.presets.find((preset) => preset.label === "Smallest");

    expect(labels).toEqual(["Zero", "Minus zero", "Maximum", "Smallest", "Infinity", "Minus infinity", "Not a number"]);
    expect(subnormal?.value).toBe(2 ** -149);
  });

  it("refuses a node that is no float", () => {
    const node = new FakeLiveNode<number>("TestGlobals.TestStandardDatatypes.TestINT", "INT");

    expect(() => new FloatRow(node)).toThrow("neither REAL nor LREAL");
  });
});
