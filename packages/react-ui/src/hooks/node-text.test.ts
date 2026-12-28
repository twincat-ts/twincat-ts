import { describe, expect, it } from "vitest";

import { LiveReading } from "../rules/shared/live-reading.ts";
import { mismatchText, noValueText, RowState } from "../rules/shared/row-state.ts";
import { RowStatus, UnreadableNote } from "../rules/shared/row-status.ts";
import type { ValueFormatter } from "../rules/shared/value-formatter.ts";
import { NodeText } from "./node-text.ts";

const decimal: ValueFormatter<number> = { text: (value) => String(value), bytes: (value) => `16#${value.toString(16)}` };
const arrivedAt = new Date(2026, 0, 1, 14, 2, 31, 204).getTime();

function reading(state: RowState, note?: UnreadableNote): LiveReading<number> {
  return new LiveReading(7, new RowStatus(state, arrivedAt, undefined, note));
}

describe("NodeText", () => {
  it("gives a live value's text and byte view, with no message", () => {
    const text = new NodeText(reading(RowState.live), decimal);

    expect(text.message).toBeUndefined();
    expect(text.text).toBe("7");
    expect(text.bytes).toBe("16#7");
    expect(text.stale).toBe(false);
    expect(text.asOf).toBeUndefined();
  });

  it("marks a stale value as old and says when it arrived", () => {
    const text = new NodeText(reading(RowState.stale), decimal);

    expect(text.message).toBeUndefined();
    expect(text.text).toBe("7");
    expect(text.stale).toBe(true);
    expect(text.asOf).toBe("14:02:31.204");
  });

  it("says No value yet while Waiting, with no value text", () => {
    const text = new NodeText(reading(RowState.waiting), decimal);

    expect(text.message).toBe(noValueText);
    expect(text.text).toBeUndefined();
    expect(text.bytes).toBeUndefined();
  });

  it("says the mismatch message in the value's place, whatever the node holds", () => {
    const text = new NodeText(reading(RowState.mismatch), decimal);

    expect(text.message).toBe(mismatchText);
    expect(text.text).toBeUndefined();
  });

  it("says the Unreadable note in the value's place", () => {
    const note = UnreadableNote.of({ reason: "subscribe failed", adsError: 1808 }, "INT");
    const text = new NodeText(reading(RowState.unreadable, note), decimal);

    expect(text.message).toBe(note.text);
    expect(text.text).toBeUndefined();
  });

  it("gives no value text to a view that draws the value itself", () => {
    const text = new NodeText(reading(RowState.live));

    expect(text.message).toBeUndefined();
    expect(text.text).toBeUndefined();
    expect(text.bytes).toBeUndefined();
  });
});
