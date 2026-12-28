import { describe, expect, it } from "vitest";

import { FakeLiveNode } from "../../shared/fake-live-node.ts";
import { StringRow } from "./string-row.ts";

/** The preset values of a row for a string node typed `typeName`, by label. */
function presetsOf(typeName: string): Readonly<Record<string, string>> {
  const row = new StringRow(new FakeLiveNode<string>("TestGlobals.TestStrings.Length10", typeName));
  return Object.fromEntries(row.presets.map((preset) => [preset.label, preset.value]));
}

describe("StringRow", () => {
  it("labels an alias with its base type", () => {
    const row = new StringRow(new FakeLiveNode<string>("TestGlobals.TestAliases.Name", "T_Name"));

    expect(row.typeLabel).toBe("T_Name : STRING(32)");
  });

  it("offers Empty, the full length and the whole non-ASCII sample where it fits", () => {
    expect(presetsOf("STRING")).toEqual({
      Empty: "",
      "Full length": "ABCDEFGHIJKLMNOPQRSTUVWXYZ".repeat(4).slice(0, 80),
      "Non-ASCII": "Grüße € ±°µ",
    });
  });

  it("cuts the non-ASCII sample to a short string", () => {
    expect(presetsOf("STRING(10)")["Non-ASCII"]).toBe("Grüße € ±°");
  });

  it("leaves the non-ASCII sample out when none of it fits", () => {
    expect(presetsOf("STRING(1)")).toEqual({ Empty: "", "Full length": "A" });
  });

  it("shows a long text by its start and length, with the whole text on hand", () => {
    const row = new StringRow(new FakeLiveNode<string>("TestGlobals.TestStrings.Length81", "STRING(81)"));
    const long = "A".repeat(255);

    expect(row.formatter.text(long)).toBe(`"${"A".repeat(72)}…" (len 255)`);
    expect(row.full(long)).toBe(`"${long}"`);
    expect(row.full("short")).toBeUndefined();
  });

  it("takes an empty box as nothing typed", () => {
    const row = new StringRow(new FakeLiveNode<string>("TestGlobals.TestStrings.Length10", "STRING(10)"));

    expect(row.parser.parse("").ok).toBe(false);
    expect(row.parser.parse(" ")).toEqual({ ok: true, value: " " });
  });

  it("refuses a node that is no string", () => {
    const node = new FakeLiveNode<string>("TestGlobals.TestStandardDatatypes.TestINT", "INT");

    expect(() => new StringRow(node)).toThrow("no STRING type");
  });
});
