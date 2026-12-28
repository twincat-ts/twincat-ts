import { describe, expect, it } from "vitest";

import { FakeLiveNode } from "../testing/fake-live-node.ts";
import { TypeTable } from "../shared/type-table.ts";
import { StringFormatter } from "./string-formatter.ts";
import { StringType } from "./string-type.ts";

describe("StringFormatter", () => {
  const type = StringType.of(new FakeLiveNode<string>("MAIN.Label", "STRING").meta, TypeTable.empty);
  if (type === undefined) {
    throw new Error("STRING is a string type.");
  }

  const formatter = new StringFormatter(type);

  it("quotes the text so outer spaces show", () => {
    expect(formatter.text(" padded ")).toBe('" padded "');
  });

  it("shows the empty string as a value, not as a missing one", () => {
    expect(formatter.text("")).toBe('""');
    expect(formatter.bytes("")).toBe("len 0 / 80");
  });

  it("cuts a long text to its first characters and its length", () => {
    expect(formatter.brief("short")).toBe('"short"');
    expect(formatter.brief("A".repeat(80))).toBe(`"${"A".repeat(24)}…" (len 80)`);
  });

  it("adds the non-ASCII count when characters above 127 are present", () => {
    expect(formatter.bytes("Grüße € ±°µ")).toBe("len 11 / 80 · non-ASCII 6");
  });
});
