import { describe, expect, it } from "vitest";

import { LiveReading } from "./live-reading.ts";
import { RowState } from "./row-state.ts";
import { RowStatus } from "./row-status.ts";

function readingIn(state: RowState, value: number | undefined): LiveReading<number> {
  return new LiveReading(value, new RowStatus(state, 10, state === RowState.live ? undefined : "reason"));
}

describe("LiveReading", () => {
  it("shows the value while Live or Stale", () => {
    expect(readingIn(RowState.live, 0).shown).toBe(0);
    expect(readingIn(RowState.stale, -1).shown).toBe(-1);
  });

  it("never shows a value while Waiting or Mismatch, even when one is held", () => {
    expect(readingIn(RowState.waiting, 0).shown).toBeUndefined();
    expect(readingIn(RowState.mismatch, 42).shown).toBeUndefined();
  });

  it("passes the status's state and disabled reason through", () => {
    const reading = readingIn(RowState.stale, 1);

    expect(reading.state).toBe(RowState.stale);
    expect(reading.disabledReason).toBe("reason");
    expect(reading.value).toBe(1);
  });
});
