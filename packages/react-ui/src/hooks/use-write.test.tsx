// @vitest-environment jsdom
import { type LeafNode, PlcConnection } from "@twincat-ts/react";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { FakeLiveNode } from "../rules/testing/fake-live-node.ts";
import { WriteOutcome, type WriteTimer } from "../rules/shared/write-model.ts";
import { WritePhase } from "../rules/shared/write-status.ts";
import { connectFakeGateway } from "./testing/fake-gateway.ts";
import { useWrite, type WriteHandle } from "./use-write.ts";

/** A node holding a current value, as a live row's is. */
function currentNode(): FakeLiveNode<number> {
  const node = new FakeLiveNode<number>("MAIN.ints.s8");
  node.deliver(1, 10);
  return node;
}

/** A timer whose writes all end unconfirmed. */
const neverConfirmed: WriteTimer = {
  time: () => ({
    markSent: () => undefined,
    cancel: () => undefined,
    result: Promise.resolve({ outcome: WriteOutcome.unconfirmed }),
  }),
};

function SpeedWriter({ node, onHandle }: { readonly node: LeafNode<number>; readonly onHandle: (handle: WriteHandle<number>) => void }) {
  onHandle(useWrite(node));
  return null;
}

describe("useWrite", () => {
  afterEach(() => {
    cleanup();
    PlcConnection.current?.close();
    document.body.replaceChildren();
  });

  it("writes through the node's set", async () => {
    const node = currentNode();
    const { result } = renderHook(() => useWrite(node));

    await act(() => result.current.write(5));

    expect(node.writes).toEqual([5]);
  });

  it("sends nothing while the last write is in flight", async () => {
    const node = currentNode();
    node.writeDelayMs = 1;
    const { result } = renderHook(() => useWrite(node));

    let sent: Promise<void> = Promise.resolve();
    act(() => {
      sent = result.current.write(5);
    });
    expect(result.current.status.isWriting).toBe(true);

    await act(() => result.current.write(6));
    expect(node.writes).toEqual([5]);

    await act(() => sent);
    expect(result.current.status.isWriting).toBe(false);
  });

  it("reports a failed write without rejecting, until it is dismissed", async () => {
    const node = currentNode();
    node.failWith = new Error("ADS 1793");
    const { result } = renderHook(() => useWrite(node));

    await act(() => result.current.write(5));
    expect(result.current.status.feedback).toBe("Failed: ADS 1793");

    act(() => {
      result.current.dismiss();
    });
    expect(result.current.status.phase).toBe(WritePhase.idle);
  });

  it("refuses a write on a node with no current value, sending nothing", async () => {
    const node = new FakeLiveNode<number>("MAIN.ints.s8");
    const { result } = renderHook(() => useWrite(node));

    await act(() => result.current.write(5));

    expect(node.writes).toEqual([]);
    expect(result.current.status.phase).toBe(WritePhase.failed);
  });

  it("dismissing focuses the control that started the write, or says it is gone", async () => {
    const node = currentNode();
    node.failWith = new Error("ADS 1793");
    const { result } = renderHook(() => useWrite(node));
    const control = document.createElement("button");
    document.body.append(control);
    control.focus();

    await act(() => result.current.write(5));
    control.blur();

    let refocused = false;
    act(() => {
      refocused = result.current.dismiss();
    });
    expect(refocused).toBe(true);
    expect(document.activeElement).toBe(control);

    control.remove();
    act(() => {
      refocused = result.current.dismiss();
    });
    expect(refocused).toBe(false);
  });

  it("never reads as unconfirmed with no timing", async () => {
    const node = currentNode();
    const { result } = renderHook(() => useWrite(node));

    await act(() => result.current.write(5));

    expect(result.current.status.phase).toBe(WritePhase.idle);
  });

  it("reads as unconfirmed when the app's timer says so, stating its wait", async () => {
    const node = currentNode();
    const { result } = renderHook(() => useWrite(node, { timer: neverConfirmed, unconfirmedAfterMs: 2000 }));

    await act(() => result.current.write(5));

    expect(result.current.status.phase).toBe(WritePhase.unconfirmed);
    expect(result.current.status.feedback).toContain("2 s");
  });

  it("keeps the path subscribed while mounted, and writes a real node through its gateway", async () => {
    const { plc, gateway } = connectFakeGateway();
    let handle: WriteHandle<number> | undefined;
    const view = render(
      <SpeedWriter
        node={plc.MAIN.speed}
        onHandle={(latest) => {
          handle = latest;
        }}
      />,
    );
    await act(() => Promise.resolve());
    expect(gateway.sent).toEqual([{ op: "subscribe", paths: ["MAIN.speed"] }]);

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.speed", 1);
    });
    await act(() => handle?.write(2) ?? Promise.resolve());
    expect(gateway.writes).toEqual([2]);

    view.unmount();
    await Promise.resolve();
    expect(gateway.sent).toContainEqual({ op: "unsubscribe", paths: ["MAIN.speed"] });
  });
});
