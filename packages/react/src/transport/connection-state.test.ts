import { describe, expect, it } from "vitest";

import { ConnectionState, initialConnectionState, isLive } from "./connection-state.ts";

describe("ConnectionState", () => {
  it("names the four states", () => {
    expect(Object.values(ConnectionState)).toEqual([
      "connecting",
      "live",
      "disconnected",
      "mismatched",
    ]);
  });

  it("starts in a state that is not live", () => {
    expect(initialConnectionState).toBe(ConnectionState.connecting);
    expect(isLive(initialConnectionState)).toBe(false);
  });

  it("treats only live as live", () => {
    const live = Object.values(ConnectionState).filter(isLive);

    expect(live).toEqual([ConnectionState.live]);
  });
});
