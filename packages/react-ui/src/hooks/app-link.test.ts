import { ConnectionState } from "@twincat-ts/react";
import { describe, expect, it } from "vitest";

import { AppLink } from "./app-link.ts";

describe("AppLink", () => {
  it("reads as disconnected with no PLC state while no connection is open", () => {
    const link = new AppLink();

    expect(link.state).toBe(ConnectionState.disconnected);
    expect(link.plc).toBeUndefined();
  });
});
