import { autorun } from "mobx";
import type { GatewayMessage } from "@twincat-ts/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ConnectionState } from "../transport/connection-state.ts";
import { FakeTransport } from "../transport/fake-transport.ts";
import { catchUpSeq } from "../transport/catch-up-reads.ts";
import { PlcStore } from "./plc-store.ts";

const hello: GatewayMessage = { op: "hello", target: "local", symbolVersion: 2, typesHash: "" };

function observe(store: PlcStore, path: string): () => void {
  return autorun(() => {
    void store.sample(path);
  });
}

async function nextTick(): Promise<void> {
  await Promise.resolve();
}

function setup(): { transport: FakeTransport; store: PlcStore } {
  const transport = new FakeTransport();
  const store = new PlcStore(transport);
  return { transport, store };
}

describe("PlcStore", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("subscribes a path on its first observer and unsubscribes on its last", async () => {
    const { transport, store } = setup();

    const stopFirst = observe(store, "MAIN.speed");
    const stopSecond = observe(store, "MAIN.speed");
    await nextTick();
    expect(transport.takeSent()).toEqual([{ op: "subscribe", paths: ["MAIN.speed"] }]);

    stopFirst();
    await nextTick();
    expect(transport.takeSent()).toEqual([]);

    stopSecond();
    await nextTick();
    expect(transport.takeSent()).toEqual([{ op: "unsubscribe", paths: ["MAIN.speed"] }]);
  });

  it("batches the paths observed in one tick into one subscribe", async () => {
    const { transport, store } = setup();

    const stopSpeed = observe(store, "MAIN.speed");
    const stopTorque = observe(store, "MAIN.torque");
    await nextTick();
    expect(transport.takeSent()).toEqual([
      { op: "subscribe", paths: ["MAIN.speed", "MAIN.torque"] },
    ]);

    stopSpeed();
    stopTorque();
    await nextTick();
    expect(transport.takeSent()).toEqual([
      { op: "unsubscribe", paths: ["MAIN.speed", "MAIN.torque"] },
    ]);
  });

  it("holds no sample for a path until the gateway sends one", () => {
    const { transport, store } = setup();
    const stop = observe(store, "MAIN.speed");

    expect(store.sample("MAIN.speed")).toBeUndefined();

    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 1, value: 0 }] });
    expect(store.sample("MAIN.speed")?.value).toBe(0);

    stop();
  });

  it("drops a value whose seq is older than the stored one", () => {
    const { transport, store } = setup();
    const stop = observe(store, "MAIN.speed");

    transport.emit({
      op: "values",
      updates: [
        { path: "MAIN.speed", seq: 4, value: "new" },
        { path: "MAIN.speed", seq: 3, value: "old" },
      ],
    });
    expect(store.sample("MAIN.speed")?.value).toBe("new");

    stop();
  });

  it("accepts a lower seq after a new gateway session says hello", () => {
    const { transport, store } = setup();
    const stop = observe(store, "MAIN.speed");
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 9, value: 1 }] });

    transport.emit(hello);
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 1, value: 2 }] });
    expect(store.sample("MAIN.speed")?.value).toBe(2);
    expect(store.sample("MAIN.speed")?.session).toBe(1);

    stop();
  });

  it("stamps each value with its receive time and the current session", () => {
    vi.useFakeTimers({ now: 1_000 });
    const { transport, store } = setup();
    const stop = observe(store, "MAIN.speed");

    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 1, value: 4 }] });
    expect(store.sample("MAIN.speed")).toEqual({ value: 4, at: 1_000, session: 0, runPhase: 0 });

    vi.setSystemTime(1_500);
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 2, value: 4 }] });
    expect(store.sample("MAIN.speed")).toEqual({ value: 4, at: 1_500, session: 0, runPhase: 0 });

    vi.setSystemTime(2_000);
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 1, value: 3 }] });
    expect(store.sample("MAIN.speed")).toEqual({ value: 4, at: 1_500, session: 0, runPhase: 0 });

    stop();
  });

  it("advances the session on each hello", () => {
    const { transport, store } = setup();
    const seen: number[] = [];
    const stop = autorun(() => {
      seen.push(store.currentSession);
    });

    transport.emit(hello);
    transport.emit(hello);
    expect(seen).toEqual([0, 1, 2]);

    stop();
  });

  it("advances the run phase when the PLC moves between run and stop or offline", () => {
    const { transport, store } = setup();
    const seen: number[] = [];
    const stop = autorun(() => {
      seen.push(store.currentRunPhase);
    });

    transport.emit({ op: "status", plc: "run", mismatched: [] });
    transport.emit({ op: "status", plc: "run", mismatched: ["MAIN.speed"] });
    transport.emit({ op: "status", plc: "stop", mismatched: [] });
    transport.emit({ op: "status", plc: "offline", mismatched: [] });
    transport.emit({ op: "status", plc: "run", mismatched: [] });
    expect(seen).toEqual([0, 1, 2]);

    stop();
  });

  it("does not count a session's first status as a run state move", () => {
    const { transport, store } = setup();
    transport.emit({ op: "status", plc: "run", mismatched: [] });

    transport.emit(hello);
    transport.emit({ op: "status", plc: "stop", mismatched: [] });
    expect(store.currentRunPhase).toBe(0);

    transport.emit({ op: "status", plc: "run", mismatched: [] });
    expect(store.currentRunPhase).toBe(1);
  });

  it("stamps each value with the current run phase", () => {
    const { transport, store } = setup();
    const stop = observe(store, "MAIN.speed");
    transport.emit({ op: "status", plc: "run", mismatched: [] });
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 1, value: 4 }] });
    expect(store.sample("MAIN.speed")?.runPhase).toBe(0);

    transport.emit({ op: "status", plc: "stop", mismatched: [] });
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 2, value: 5 }] });
    expect(store.sample("MAIN.speed")?.runPhase).toBe(1);

    stop();
  });

  it("forgets a path's value once it is unsubscribed", async () => {
    const { transport, store } = setup();
    const stop = observe(store, "MAIN.speed");
    await nextTick();
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 1, value: 5 }] });

    stop();
    await nextTick();
    expect(transport.takeSent()).toContainEqual({ op: "unsubscribe", paths: ["MAIN.speed"] });
    const stopAgain = observe(store, "MAIN.speed");
    expect(store.sample("MAIN.speed")).toBeUndefined();

    stopAgain();
  });

  it("ignores values for paths nothing observes", () => {
    const { transport, store } = setup();

    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 1, value: 5 }] });
    const stop = observe(store, "MAIN.speed");
    expect(store.sample("MAIN.speed")).toBeUndefined();

    stop();
  });

  it("keeps the latest status for per-path mismatch queries", () => {
    const { transport, store } = setup();
    expect(store.plcState).toBeUndefined();
    expect(store.isMismatched("MAIN.speed")).toBe(false);

    transport.emit({ op: "status", plc: "run", mismatched: ["MAIN.speed"] });
    expect(store.plcState).toBe("run");
    expect(store.isMismatched("MAIN.speed")).toBe(true);
    expect(store.isMismatched("MAIN.torque")).toBe(false);

    transport.emit({ op: "status", plc: "stop", mismatched: [] });
    expect(store.plcState).toBe("stop");
    expect(store.isMismatched("MAIN.speed")).toBe(false);
  });

  it("lists the mismatched paths of the latest status as one stable array", () => {
    const { transport, store } = setup();
    expect(store.mismatchedPaths).toEqual([]);

    transport.emit({ op: "status", plc: "run", mismatched: ["MAIN.speed", "MAIN.torque"] });
    const paths = store.mismatchedPaths;
    expect(paths).toEqual(["MAIN.speed", "MAIN.torque"]);
    expect(store.mismatchedPaths).toBe(paths);

    transport.emit({ op: "status", plc: "run", mismatched: [] });
    expect(store.mismatchedPaths).toEqual([]);
  });

  it.each([ConnectionState.disconnected, ConnectionState.connecting])(
    "clears the run state when a live connection turns %s",
    (state) => {
      const { transport, store } = setup();
      transport.setState(ConnectionState.live);
      transport.emit({ op: "status", plc: "run", mismatched: ["MAIN.speed"] });

      transport.setState(state);
      expect(store.plcState).toBeUndefined();
      expect(store.mismatchedPaths).toEqual([]);
      expect(store.isMismatched("MAIN.speed")).toBe(false);
    },
  );

  it("clears the run state on hello until the status after it", () => {
    const { transport, store } = setup();
    transport.setState(ConnectionState.live);
    transport.emit({ op: "status", plc: "run", mismatched: ["MAIN.speed"] });

    transport.emit(hello);
    expect(store.plcState).toBeUndefined();
    expect(store.mismatchedPaths).toEqual([]);
    expect(store.isMismatched("MAIN.speed")).toBe(false);

    transport.emit({ op: "status", plc: "stop", mismatched: ["MAIN.torque"] });
    expect(store.plcState).toBe("stop");
    expect(store.mismatchedPaths).toEqual(["MAIN.torque"]);
    expect(store.isMismatched("MAIN.torque")).toBe(true);
  });

  it("keeps the latest status when the connection turns mismatched", () => {
    const { transport, store } = setup();
    transport.setState(ConnectionState.live);
    transport.emit({ op: "status", plc: "run", mismatched: ["MAIN.speed"] });

    transport.setState(ConnectionState.mismatched);
    expect(store.plcState).toBe("run");
    expect(store.mismatchedPaths).toEqual(["MAIN.speed"]);
    expect(store.isMismatched("MAIN.speed")).toBe(true);
  });

  it("returns the same empty array across repeated clears", () => {
    const { transport, store } = setup();
    const empty = store.mismatchedPaths;
    const seen: (readonly string[])[] = [];
    const stop = autorun(() => {
      seen.push(store.mismatchedPaths);
    });

    transport.setState(ConnectionState.live);
    transport.setState(ConnectionState.disconnected);
    transport.setState(ConnectionState.connecting);
    transport.emit(hello);
    expect(store.mismatchedPaths).toBe(empty);
    expect(seen).toEqual([empty]);

    transport.emit({ op: "status", plc: "run", mismatched: ["MAIN.speed"] });
    transport.setState(ConnectionState.disconnected);
    expect(store.mismatchedPaths).toBe(empty);
    expect(seen).toHaveLength(3);

    stop();
  });

  it("follows the transport's connection state observably", () => {
    const { transport, store } = setup();
    const seen: ConnectionState[] = [];
    const stop = autorun(() => {
      seen.push(store.connectionState);
    });

    transport.setState(ConnectionState.live);
    transport.setState(ConnectionState.disconnected);
    expect(seen).toEqual([
      ConnectionState.connecting,
      ConnectionState.live,
      ConnectionState.disconnected,
    ]);

    stop();
  });

  it("reads and writes through the transport", async () => {
    const { transport, store } = setup();

    const read = store.read("MAIN.speed");
    transport.takeRead("MAIN.speed").resolve(12);
    await expect(read).resolves.toBe(12);

    const write = store.write("MAIN.speed", 13);
    const pending = transport.takeWrite("MAIN.speed");
    expect(pending.value).toBe(13);
    pending.resolve();
    await expect(write).resolves.toBeUndefined();
  });

  it("holds a path's unreadable answer until a live update clears it", async () => {
    const { transport, store } = setup();
    const stop = observe(store, "MAIN.ref");
    await nextTick();

    transport.emit({ op: "unreadable", path: "MAIN.ref", reason: "No target.", adsError: 1796 });
    expect(store.unreadable("MAIN.ref")).toEqual({ reason: "No target.", adsError: 1796 });
    expect(store.unreadable("MAIN.other")).toBeUndefined();

    transport.emit({ op: "values", updates: [{ path: "MAIN.ref", seq: 1, value: 3 }] });
    expect(store.unreadable("MAIN.ref")).toBeUndefined();

    stop();
  });

  it("holds an unreadable answer through a catch-up value, in either order", async () => {
    const { transport, store } = setup();
    const stop = observe(store, "MAIN.ref");
    await nextTick();
    const failure: GatewayMessage = { op: "unreadable", path: "MAIN.ref", reason: "No target." };
    const catchUp: GatewayMessage = { op: "values", updates: [{ path: "MAIN.ref", seq: catchUpSeq, value: 3 }] };

    transport.emit(failure);
    transport.emit(catchUp);
    expect(store.unreadable("MAIN.ref")).toEqual({ reason: "No target." });

    transport.emit(hello);
    transport.emit(catchUp);
    transport.emit(failure);
    expect(store.unreadable("MAIN.ref")).toEqual({ reason: "No target." });
    expect(store.sample("MAIN.ref")?.value).toBe(3);

    stop();
  });

  it("holds an unreadable answer through a one-off read", async () => {
    const { transport, store } = setup();
    const stop = observe(store, "MAIN.ref");
    await nextTick();
    transport.emit({ op: "unreadable", path: "MAIN.ref", reason: "No target." });

    const read = store.read("MAIN.ref");
    transport.takeRead("MAIN.ref").resolve(3);
    await read;

    expect(store.unreadable("MAIN.ref")).toEqual({ reason: "No target." });
    stop();
  });

  it("clears an unreadable answer on readable, with no value and for that path only", async () => {
    const { transport, store } = setup();
    const stop = observe(store, "MAIN.ref");
    const stopOther = observe(store, "MAIN.other");
    await nextTick();
    transport.emit({ op: "unreadable", path: "MAIN.ref", reason: "No target." });
    transport.emit({ op: "unreadable", path: "MAIN.other", reason: "No target." });
    const seen: unknown[] = [];
    const stopSeen = autorun(() => {
      seen.push(store.unreadable("MAIN.ref")?.reason);
    });

    transport.emit({ op: "readable", path: "MAIN.ref" });

    expect(seen).toEqual(["No target.", undefined]);
    expect(store.sample("MAIN.ref")).toBeUndefined();
    expect(store.unreadable("MAIN.other")).toBeDefined();
    stopSeen();
    stopOther();
    stop();
  });

  it("takes the catch-up read after readable over the seq the path reached before it", async () => {
    const { transport, store } = setup();
    const stop = observe(store, "MAIN.ref");
    await nextTick();
    transport.emit({ op: "values", updates: [{ path: "MAIN.ref", seq: 5, value: 1.5 }] });
    transport.emit({ op: "unreadable", path: "MAIN.ref", reason: "No target." });

    transport.emit({ op: "readable", path: "MAIN.ref" });
    transport.emit({ op: "values", updates: [{ path: "MAIN.ref", seq: catchUpSeq, value: 2.5 }] });

    expect(store.sample("MAIN.ref")?.value).toBe(2.5);
    expect(store.unreadable("MAIN.ref")).toBeUndefined();

    transport.emit({ op: "values", updates: [{ path: "MAIN.ref", seq: 6, value: 3.5 }] });

    expect(store.sample("MAIN.ref")?.value).toBe(3.5);
    stop();
  });

  it("keeps a live update after readable over a catch-up read that lands behind it", async () => {
    const { transport, store } = setup();
    const stop = observe(store, "MAIN.ref");
    await nextTick();
    transport.emit({ op: "values", updates: [{ path: "MAIN.ref", seq: 5, value: 1.5 }] });
    transport.emit({ op: "unreadable", path: "MAIN.ref", reason: "No target." });

    transport.emit({ op: "readable", path: "MAIN.ref" });
    transport.emit({ op: "values", updates: [{ path: "MAIN.ref", seq: 6, value: 3.5 }] });
    transport.emit({ op: "values", updates: [{ path: "MAIN.ref", seq: catchUpSeq, value: 2.5 }] });

    expect(store.sample("MAIN.ref")?.value).toBe(3.5);
    stop();
  });

  it("holds a failure told after readable through the catch-up read readable started", async () => {
    const { transport, store } = setup();
    const stop = observe(store, "MAIN.ref");
    await nextTick();
    transport.emit({ op: "unreadable", path: "MAIN.ref", reason: "No target." });

    transport.emit({ op: "readable", path: "MAIN.ref" });
    transport.emit({ op: "unreadable", path: "MAIN.ref", reason: "Still no target." });
    transport.emit({ op: "values", updates: [{ path: "MAIN.ref", seq: catchUpSeq, value: 2.5 }] });

    expect(store.unreadable("MAIN.ref")).toEqual({ reason: "Still no target." });
    expect(store.sample("MAIN.ref")?.value).toBe(2.5);
    stop();
  });

  it("clears every unreadable answer on the next hello", async () => {
    const { transport, store } = setup();
    const stop = observe(store, "MAIN.ref");
    await nextTick();
    transport.emit({ op: "unreadable", path: "MAIN.ref", reason: "No target." });

    transport.emit(hello);

    expect(store.unreadable("MAIN.ref")).toBeUndefined();
    stop();
  });

  it("clears an unreadable answer on release", async () => {
    const { transport, store } = setup();
    const stop = observe(store, "MAIN.ref");
    await nextTick();
    transport.emit({ op: "unreadable", path: "MAIN.ref", reason: "No target." });

    stop();
    await nextTick();
    const stopAgain = observe(store, "MAIN.ref");

    expect(store.unreadable("MAIN.ref")).toBeUndefined();
    stopAgain();
  });

  it("stops listening to the transport once disposed", () => {
    const { transport, store } = setup();

    store.dispose();
    transport.setState(ConnectionState.live);
    transport.emit({ op: "status", plc: "run", mismatched: ["MAIN.speed"] });

    expect(store.connectionState).toBe(ConnectionState.connecting);
    expect(store.isMismatched("MAIN.speed")).toBe(false);
  });
});
