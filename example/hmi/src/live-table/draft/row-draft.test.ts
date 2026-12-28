import type { LiveNode } from "@twincat-ts/react-ui";
import { describe, expect, it } from "vitest";

import { FakeLiveNode } from "../../shared/fake-live-node.ts";
import { leafRowOf } from "../rows/leaf-row.ts";
import { DraftEntry, RowDraft } from "./row-draft.ts";

function rowOf(typeName: string) {
  const node: LiveNode<unknown> = new FakeLiveNode<unknown>("MAIN.Value", typeName);
  return leafRowOf(node);
}

describe("DraftEntry", () => {
  it("shows the value only when the box does not already say it", () => {
    const int = rowOf("INT");

    expect(DraftEntry.typed("25", int).shown(int)).toBeUndefined();
    expect(DraftEntry.typed("16#19", int).shown(int)).toBe("25");
  });

  it("shows a value that has no text of its own", () => {
    const bool = rowOf("BOOL");
    const text = rowOf("STRING(20)");

    expect(DraftEntry.picked(true, bool).shown(bool)).toBe("TRUE");
    expect(DraftEntry.picked("", text).shown(text)).toBe('""');
  });

  it("puts a picked member's name in the box", () => {
    const color = rowOf("E_Color");
    const entry = DraftEntry.picked(1, color);

    expect(entry.text).toBe("Green");
    expect(entry.shown(color)).toBeUndefined();
  });
});

describe("RowDraft", () => {
  const int = rowOf("INT");

  it("holds the changes that parse and names the first that does not", () => {
    const draft = RowDraft.empty.with("[1, 1]", DraftEntry.typed("4", int)).with("[2, 3]", DraftEntry.typed("40000", int));

    expect([...draft.values]).toEqual([["[1, 1]", 4]]);
    expect(draft.error).toBe("[2, 3]: Out of range. Allowed: -32768..32767");
  });

  it("drops a change that goes back to the live value", () => {
    const draft = RowDraft.empty.with("Count", DraftEntry.typed("4", int)).with("Count", undefined);

    expect(draft.entries.size).toBe(0);
  });
});
