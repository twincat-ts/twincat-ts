import { describe, expect, it } from "vitest";

import { WritePhase, WriteStatus } from "./write-status.ts";

describe("WriteStatus", () => {
  it("is idle with nothing to report", () => {
    const status = WriteStatus.idle;

    expect(status.phase).toBe(WritePhase.idle);
    expect(status.isWriting).toBe(false);
    expect(status.feedback).toBeUndefined();
    expect(status.dismissible).toBe(false);
  });

  it("holds back the target of a write just sent", () => {
    const status = WriteStatus.writing;

    expect(status.isWriting).toBe(true);
    expect(status.isSlow).toBe(false);
    expect(status.target).toBeUndefined();
  });

  it("holds the target of a slow write, with no line under the row", () => {
    const status = WriteStatus.slow(305419896);

    expect(status.isWriting).toBe(true);
    expect(status.isSlow).toBe(true);
    expect(status.target).toBe(305419896);
    expect(status.feedback).toBeUndefined();
  });

  it("states a failure with its message, dismissibly", () => {
    const status = WriteStatus.failed("ADS error 1793 (0x701), service not supported.");

    expect(status.feedback).toBe("Failed: ADS error 1793 (0x701), service not supported.");
    expect(status.dismissible).toBe(true);
    expect(status.target).toBeUndefined();
  });

  it("says the value stayed when the PLC accepted a write without changing", () => {
    const status = WriteStatus.unconfirmed(1000);

    expect(status.feedback).toBe("The PLC accepted the write, but the value didn't change within 1 s. The PLC program may be overwriting it.");
    expect(status.dismissible).toBe(true);
  });
});
