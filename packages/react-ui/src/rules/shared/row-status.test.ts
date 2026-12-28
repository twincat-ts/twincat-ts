import { describe, expect, it } from "vitest";

import { FakeLink } from "../testing/fake-link.ts";
import { FakeLiveNode } from "../testing/fake-live-node.ts";
import { LinkState } from "./link-reader.ts";
import { LiveReading } from "./live-reading.ts";
import { RowState } from "./row-state.ts";
import { RowStatus } from "./row-status.ts";

/** A node with one value at `at`, on a live link to a running PLC. */
function setUp(at = 1000) {
  const node = new FakeLiveNode<number>("MAIN.ints.s16");
  node.deliver(-32768, at);
  const link = new FakeLink();
  return { node, link };
}

describe("RowStatus.of", () => {
  it("is Waiting with no value, whatever the link", () => {
    const node = new FakeLiveNode<number>("MAIN.ints.s16");
    const link = new FakeLink();

    const status = RowStatus.of(node, link);

    expect(status.state).toBe(RowState.waiting);
    expect(status.updatedAt).toBeUndefined();
    expect(status.disabledReason).toBe("Disabled until the first reading arrives.");
    expect(status.writable).toBe(false);
  });

  it("is Live with a current value over a live link to a running PLC", () => {
    const { node, link } = setUp(1234);

    const status = RowStatus.of(node, link);

    expect(status.state).toBe(RowState.live);
    expect(status.updatedAt).toBe(1234);
    expect(status.disabledReason).toBeUndefined();
    expect(status.writable).toBe(true);
  });

  it("is Stale with the reason for each failed live condition", () => {
    const { node, link } = setUp();
    const reasonFor = (state: LinkState, plc: "run" | "stop" | "offline" | undefined) => {
      link.update(state, plc);
      const status = RowStatus.of(node, link);
      expect(status.state).toBe(RowState.stale);
      return status.disabledReason;
    };

    expect(reasonFor(LinkState.disconnected, "run")).toBe("Disabled while the gateway is disconnected.");
    expect(reasonFor(LinkState.connecting, "run")).toBe("Disabled while the gateway connects.");
    expect(reasonFor(LinkState.live, "stop")).toBe("Disabled while the PLC is stopped.");
    expect(reasonFor(LinkState.live, "offline")).toBe("Disabled while the PLC is unreachable over ADS.");
    expect(reasonFor(LinkState.live, undefined)).toBe(
      "Disabled until the gateway reports the PLC state.",
    );
  });

  it("stays Stale after a resubscribe until a value arrives again", () => {
    const { node, link } = setUp(1000);
    node.resubscribe();

    const retained = RowStatus.of(node, link);
    expect(retained.state).toBe(RowState.stale);
    expect(retained.updatedAt).toBe(1000);
    expect(retained.disabledReason).toBe("Disabled until the value catches up after the reconnect.");

    node.deliver(-32768, 2000);
    expect(RowStatus.of(node, link).state).toBe(RowState.live);
  });

  it("is Mismatch when the path is mismatched, even while otherwise live", () => {
    const { node, link } = setUp();
    node.setMismatched(true);

    const status = RowStatus.of(node, link);

    expect(status.state).toBe(RowState.mismatch);
    expect(status.disabledReason).toBe("Writes are disabled while the HMI types don't match the PLC.");
  });

  it("is Mismatch for every row when the whole connection is mismatched", () => {
    const node = new FakeLiveNode<number>("MAIN.ints.s16");
    const link = new FakeLink();
    link.update(LinkState.mismatched, "run");

    expect(RowStatus.of(node, link).state).toBe(RowState.mismatch);
  });
});

describe("RowStatus.of on an Unreadable path", () => {
  it("is Unreadable, not Waiting, with writes disabled", () => {
    const node = new FakeLiveNode<number>("MAIN.ints.s16");
    node.setUnreadable({ reason: "Device not ready", adsError: 1793 });

    const status = RowStatus.of(node, new FakeLink());

    expect(status.state).toBe(RowState.unreadable);
    expect(status.disabledReason).toBe("Disabled until the gateway delivers this path.");
    expect(status.writable).toBe(false);
  });

  it("hides a value it holds, instead of showing it Stale or Live", () => {
    const { node, link } = setUp();
    node.setUnreadable({ reason: "Device not ready" });

    const status = RowStatus.of(node, link);

    expect(status.state).toBe(RowState.unreadable);
    expect(new LiveReading(-32768, status).shown).toBeUndefined();
  });

  it("stays Unreadable while the link or the PLC is down", () => {
    const { node, link } = setUp();
    node.setUnreadable({ reason: "Device not ready" });

    link.update(LinkState.disconnected, undefined);
    expect(RowStatus.of(node, link).state).toBe(RowState.unreadable);

    link.update(LinkState.live, "stop");
    expect(RowStatus.of(node, link).state).toBe(RowState.unreadable);
  });

  it("gives way to Mismatch", () => {
    const { node, link } = setUp();
    node.setUnreadable({ reason: "Device not ready" });
    node.setMismatched(true);

    const status = RowStatus.of(node, link);

    expect(status.state).toBe(RowState.mismatch);
    expect(status.unreadable).toBeUndefined();
  });

  it("follows the other states once cleared", () => {
    const { node, link } = setUp();
    node.setUnreadable({ reason: "Device not ready" });

    node.setUnreadable(undefined);
    expect(RowStatus.of(node, link).state).toBe(RowState.live);

    const delivered = new FakeLiveNode<number>("MAIN.ints.s8");
    delivered.setUnreadable({ reason: "Device not ready" });
    delivered.deliver(1, 2000);
    expect(RowStatus.of(delivered, link).state).toBe(RowState.live);
    expect(RowStatus.of(delivered, link).unreadable).toBeUndefined();
  });

  it("stays Unreadable with writes off when a read value arrives, in either order", () => {
    const { link } = setUp();
    const readAfter = new FakeLiveNode<number>("MAIN.ints.s8");
    readAfter.setUnreadable({ reason: "Device not ready", adsError: 1796 });
    readAfter.deliverRead(1, 2000);

    const readBefore = new FakeLiveNode<number>("MAIN.ints.u8");
    readBefore.deliverRead(1, 2000);
    readBefore.setUnreadable({ reason: "Device not ready", adsError: 1796 });

    for (const node of [readAfter, readBefore]) {
      const status = RowStatus.of(node, link);

      expect(status.state).toBe(RowState.unreadable);
      expect(status.writable).toBe(false);
    }
  });

  it("goes Live on the read value it already holds once a re-open clears it", () => {
    const { link } = setUp();
    const node = new FakeLiveNode<number>("MAIN.ints.s8");
    node.setUnreadable({ reason: "Device not ready" });
    node.deliverRead(1, 2000);

    node.setUnreadable(undefined);

    expect(RowStatus.of(node, link).state).toBe(RowState.live);
    expect(RowStatus.of(node, link).writable).toBe(true);
  });

  it("says Reference not set for 1796 on a REFERENCE TO path", () => {
    const node = new FakeLiveNode<unknown>("MAIN.c.ReferenceToStruct", "REFERENCE TO ST_ComponentB");
    node.setUnreadable({ reason: "Symbol has no target", adsError: 1796 });

    const note = RowStatus.of(node, new FakeLink()).unreadable;

    expect(note?.text).toBe("Reference not set (ADS 1796)");
    expect(note?.spoken).toBe("Reference not set");
  });

  it("states the reason and code for 1796 on any other path", () => {
    const node = new FakeLiveNode<number>("MAIN.ints.s16", "INT");
    node.setUnreadable({ reason: "Symbol has no target", adsError: 1796 });

    const note = RowStatus.of(node, new FakeLink()).unreadable;

    expect(note?.text).toBe("Can't read: Symbol has no target (ADS 1796)");
    expect(note?.spoken).toBe("Can't read: Symbol has no target");
  });

  it("states the reason alone without a code, even on a REFERENCE TO path", () => {
    const node = new FakeLiveNode<unknown>("MAIN.c.ReferenceToStruct", "REFERENCE TO ST_ComponentB");
    node.setUnreadable({ reason: "Not allowed" });

    const note = RowStatus.of(node, new FakeLink()).unreadable;

    expect(note?.text).toBe("Can't read: Not allowed");
    expect(note?.spoken).toBe("Can't read: Not allowed");
  });

  it("differs from a status with other Unreadable text", () => {
    const node = new FakeLiveNode<number>("MAIN.ints.s16");
    const link = new FakeLink();
    node.setUnreadable({ reason: "first" });
    const first = RowStatus.of(node, link);

    expect(first.sameAs(RowStatus.of(node, link))).toBe(true);

    node.setUnreadable({ reason: "second" });
    expect(first.sameAs(RowStatus.of(node, link))).toBe(false);
  });
});

describe("RowStatus", () => {
  it("shows the arrival time as local hh:mm:ss.mmm", () => {
    const at = new Date(2026, 10, 1, 14, 2, 31, 4).getTime();

    const status = new RowStatus(RowState.stale, at, "reason");

    expect(status.asOf).toBe("14:02:31.004");
  });

  it("has no arrival time before any value", () => {
    const status = new RowStatus(RowState.waiting, undefined, "reason");

    expect(status.asOf).toBeUndefined();
  });

  it("is the same as another status with equal state, time and reason", () => {
    const status = new RowStatus(RowState.live, 5, undefined);

    expect(status.sameAs(new RowStatus(RowState.live, 5, undefined))).toBe(true);
    expect(status.sameAs(new RowStatus(RowState.live, 6, undefined))).toBe(false);
    expect(status.sameAs(new RowStatus(RowState.stale, 5, undefined))).toBe(false);
    expect(status.sameAs(new RowStatus(RowState.live, 5, "reason"))).toBe(false);
  });
});
