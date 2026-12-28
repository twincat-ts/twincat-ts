import { ConnectionState, PlcConnection } from "@twincat-ts/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LinkState } from "../rules/shared/link-reader.ts";
import { RowState } from "../rules/shared/row-state.ts";
import { FakeLink } from "../rules/testing/fake-link.ts";
import { FakeLiveNode } from "../rules/testing/fake-live-node.ts";
import { LiveStatus } from "./live-status.ts";
import { connectFakeGateway } from "./testing/fake-gateway.ts";

/** Lets the store flush the subscriptions batched in this tick. */
async function nextTick(): Promise<void> {
  await Promise.resolve();
}

describe("LiveStatus", () => {
  afterEach(() => {
    PlcConnection.current?.close();
  });

  it("hands out the same status object while nothing changes", () => {
    const status = new LiveStatus(new FakeLiveNode<number>("MAIN.ints.s8"), new FakeLink());

    const first = status.read();

    expect(first.state).toBe(RowState.waiting);
    expect(status.read()).toBe(first);
  });

  it("hands out a new status when the node or the link changes", () => {
    const node = new FakeLiveNode<number>("MAIN.ints.s8");
    const link = new FakeLink();
    const status = new LiveStatus(node, link);
    const waiting = status.read();

    node.deliver(-128, 10);
    const live = status.read();
    expect(live).not.toBe(waiting);
    expect(live.state).toBe(RowState.live);

    link.update(LinkState.live, "stop");
    expect(status.read().state).toBe(RowState.stale);
  });

  it("keeps the node observed while subscribed and calls back on each change", async () => {
    const { plc, gateway } = connectFakeGateway();
    gateway.startSession();
    const speed = plc.MAIN.speed;
    const status = new LiveStatus(speed);
    const onChange = vi.fn();

    const unsubscribe = status.subscribe(onChange);
    await nextTick();
    expect(gateway.sent).toEqual([{ op: "subscribe", paths: ["MAIN.speed"] }]);

    gateway.deliver("MAIN.speed", 1);
    gateway.moveTo(ConnectionState.disconnected);
    expect(onChange).toHaveBeenCalledTimes(2);

    unsubscribe();
    await nextTick();
    expect(gateway.sent).toContainEqual({ op: "unsubscribe", paths: ["MAIN.speed"] });
  });

  it("does not call back when a change leaves the status equal", () => {
    const { plc, gateway } = connectFakeGateway();
    const status = new LiveStatus(plc.MAIN.speed);
    const onChange = vi.fn();
    const unsubscribe = status.subscribe(onChange);

    gateway.moveTo(ConnectionState.disconnected);

    expect(onChange).not.toHaveBeenCalled();
    unsubscribe();
  });
});
