import type { GatewayMessage } from "@twincat-ts/protocol";
import { describe, expect, it } from "vitest";

import { ConnectionState } from "./connection-state.ts";
import { FakeTransport } from "./fake-transport.ts";

const values: GatewayMessage = {
  op: "values",
  updates: [{ path: "MAIN.speed", seq: 1, value: 3 }],
};

describe("FakeTransport", () => {
  it("starts connecting, not live", () => {
    const transport = new FakeTransport();

    expect(transport.state).toBe(ConnectionState.connecting);
  });

  it("records sent messages until taken", () => {
    const transport = new FakeTransport();

    transport.send({ op: "subscribe", paths: ["MAIN.speed"] });
    transport.send({ op: "unsubscribe", paths: ["MAIN.speed"] });
    expect(transport.sent).toHaveLength(2);

    const taken = transport.takeSent();
    expect(taken).toEqual([
      { op: "subscribe", paths: ["MAIN.speed"] },
      { op: "unsubscribe", paths: ["MAIN.speed"] },
    ]);
    expect(transport.sent).toEqual([]);
  });

  it("delivers injected messages to listeners until they unlisten", () => {
    const transport = new FakeTransport();
    const received: GatewayMessage[] = [];
    const unlisten = transport.onMessage((message) => received.push(message));

    transport.emit(values);
    expect(received).toEqual([values]);

    unlisten();
    transport.emit(values);
    expect(received).toEqual([values]);
  });

  it("keeps delivering when a listener unlistens during delivery", () => {
    const transport = new FakeTransport();
    const calls: string[] = [];
    const unlistenFirst = transport.onMessage(() => {
      calls.push("first");
      unlistenFirst();
    });
    transport.onMessage(() => calls.push("second"));

    transport.emit(values);

    expect(calls).toEqual(["first", "second"]);
  });

  it("notifies state listeners on change only", () => {
    const transport = new FakeTransport();
    const states: ConnectionState[] = [];
    transport.onStateChange((state) => states.push(state));

    transport.setState(ConnectionState.live);
    transport.setState(ConnectionState.live);
    transport.setState(ConnectionState.disconnected);

    expect(transport.state).toBe(ConnectionState.disconnected);
    expect(states).toEqual([ConnectionState.live, ConnectionState.disconnected]);
  });

  it("holds a read until the test resolves it", async () => {
    const transport = new FakeTransport();
    const result = transport.read("MAIN.speed");

    expect(transport.pendingReads.map((request) => request.path)).toEqual(["MAIN.speed"]);

    transport.takeRead("MAIN.speed").resolve(42);
    await expect(result).resolves.toBe(42);
    expect(transport.pendingReads).toEqual([]);
  });

  it("holds a write until the test rejects it", async () => {
    const transport = new FakeTransport();
    const result = transport.write("MAIN.speed", 7);

    const request = transport.takeWrite("MAIN.speed");
    expect(request.value).toBe(7);

    request.reject(new Error("Write failed."));
    await expect(result).rejects.toThrow("Write failed.");
  });

  it("takes the oldest pending request for a path", async () => {
    const transport = new FakeTransport();
    const first = transport.read("MAIN.speed");
    const other = transport.read("MAIN.mode");
    const second = transport.read("MAIN.speed");

    transport.takeRead("MAIN.speed").resolve(1);
    transport.takeRead("MAIN.speed").resolve(2);

    await expect(first).resolves.toBe(1);
    await expect(second).resolves.toBe(2);
    expect(transport.pendingReads.map((request) => request.path)).toEqual(["MAIN.mode"]);

    transport.takeRead("MAIN.mode").resolve(0);
    await expect(other).resolves.toBe(0);
  });

  it("throws when no request is pending for a path", () => {
    const transport = new FakeTransport();

    expect(() => transport.takeRead("MAIN.speed")).toThrow("No pending read of MAIN.speed.");
    expect(() => transport.takeWrite("MAIN.speed")).toThrow("No pending write of MAIN.speed.");
  });
});
