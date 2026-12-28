// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { WriteStatus } from "../rules/shared/write-status.ts";
import { useWriteOff } from "./use-write-off.ts";

const stopped = "Disabled while the PLC is stopped.";

describe("useWriteOff", () => {
  afterEach(() => {
    cleanup();
  });

  it("is on with no reason while the node takes writes and none is in flight", () => {
    const { result } = renderHook(() => useWriteOff(undefined, WriteStatus.idle));

    expect(result.current).toEqual({ off: false, reason: undefined });
  });

  it("is off for the node's own reason", () => {
    const { result } = renderHook(() => useWriteOff(stopped, WriteStatus.idle));

    expect(result.current).toEqual({ off: true, reason: stopped });
  });

  it("is off while a slow write is in flight", () => {
    const { result } = renderHook(() => useWriteOff(undefined, WriteStatus.slow(1)));

    expect(result.current).toEqual({ off: true, reason: "Disabled until the result returns." });
  });

  it("stays on while a write is too recent to show, so a fast one never flickers", () => {
    const { result } = renderHook(() => useWriteOff(undefined, WriteStatus.writing));

    expect(result.current.off).toBe(false);
  });

  it("takes a view's own wording for a write in flight", () => {
    const worded = "A write to this bit is in flight.";

    const { result } = renderHook(() => useWriteOff(undefined, WriteStatus.slow(1), worded));

    expect(result.current).toEqual({ off: true, reason: worded });
  });

  it("states the node's own reason over a write in flight", () => {
    const { result } = renderHook(() => useWriteOff(stopped, WriteStatus.slow(1)));

    expect(result.current.reason).toBe(stopped);
  });
});
