import { type ClientMessage, decode, encode, type GatewayMessage } from "@twincat-ts/protocol";
import { autorun } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlcStore } from "../store/plc-store.ts";
import { Backoff } from "./backoff.ts";
import { ConnectionState } from "./connection-state.ts";
import { catchUpSeq } from "./catch-up-reads.ts";
import { GatewaySocket, type GatewaySocketOptions, type WebSocketLike } from "./gateway-socket.ts";

const hello: GatewayMessage = { op: "hello", target: "127.0.0.1.1.1:851", symbolVersion: 1, typesHash: "" };

/** A frame msgpack cannot decode: `0xc1` is a reserved type byte. */
const malformedFrame = new Uint8Array([0xc1]).buffer;

/** A socket the test opens, feeds and drops by hand; it records every frame sent as a decoded message. */
class FakeWebSocket implements WebSocketLike {
  binaryType: BinaryType = "blob";
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  /** Messages sent so far, oldest first. */
  readonly sent: ClientMessage[] = [];
  /** Whether the transport closed this socket. */
  closed = false;

  send(data: Uint8Array<ArrayBuffer>): void {
    this.sent.push(decode(data) as ClientMessage);
  }

  close(): void {
    this.closed = true;
  }

  open(): void {
    this.onopen?.(new Event("open"));
  }

  receive(message: GatewayMessage): void {
    this.receiveFrame(encode(message).slice().buffer);
  }

  /** Delivers `data` as one binary frame, whatever it holds. */
  receiveFrame(data: ArrayBuffer): void {
    this.onmessage?.(new MessageEvent("message", { data }));
  }

  drop(): void {
    this.onclose?.(new CloseEvent("close"));
  }

  /** The id of the last read or write sent for `path`. */
  requestId(path: string): number {
    const request = this.sent.findLast(
      (message) => (message.op === "read" || message.op === "write") && message.path === path,
    );
    if (request === undefined || !("id" in request)) {
      throw new Error(`No request for ${path} was sent.`);
    }

    return request.id;
  }
}

/** A `GatewaySocket` wired to fake sockets, one per connection attempt. */
class Harness {
  readonly sockets: FakeWebSocket[] = [];
  readonly transport: GatewaySocket;

  constructor(options: Partial<GatewaySocketOptions> = {}) {
    this.transport = new GatewaySocket({
      url: "ws://gateway.test",
      createSocket: () => this.#createSocket(),
      ...options,
    });
  }

  /** The socket of the latest connection attempt. */
  get socket(): FakeWebSocket {
    const socket = this.sockets.at(-1);
    if (socket === undefined) {
      throw new Error("No socket was created.");
    }

    return socket;
  }

  /** Opens the latest socket and has the gateway say hello. */
  sync(): FakeWebSocket {
    this.socket.open();
    this.socket.receive(hello);
    return this.socket;
  }

  #createSocket(): FakeWebSocket {
    const socket = new FakeWebSocket();
    this.sockets.push(socket);
    return socket;
  }
}

describe("GatewaySocket", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("connection state", () => {
    it("connects at once and goes live on hello, not on open", () => {
      const harness = new Harness();
      const states: ConnectionState[] = [];
      harness.transport.onStateChange((state) => states.push(state));
      expect(harness.socket.binaryType).toBe("arraybuffer");
      expect(harness.transport.state).toBe(ConnectionState.connecting);

      harness.socket.open();
      expect(harness.transport.state).toBe(ConnectionState.connecting);

      harness.socket.receive(hello);
      expect(states).toEqual([ConnectionState.live]);
    });

    it("forwards hello, values and status but keeps results and pongs", async () => {
      const harness = new Harness();
      const received: GatewayMessage[] = [];
      harness.transport.onMessage((message) => received.push(message));
      const socket = harness.sync();
      const read = harness.transport.read("MAIN.speed");
      const values: GatewayMessage = { op: "values", updates: [{ path: "MAIN.speed", seq: 4, value: 2 }] };
      const status: GatewayMessage = { op: "status", plc: "run", mismatched: [] };

      socket.receive(values);
      socket.receive(status);
      socket.receive({ op: "pong", t: 0 });
      socket.receive({ op: "result", id: socket.requestId("MAIN.speed"), value: 2 });

      await expect(read).resolves.toBe(2);
      expect(received).toEqual([hello, values, status]);
    });
  });

  describe("requests", () => {
    it("matches results to reads by id, in any order", async () => {
      const harness = new Harness();
      const socket = harness.sync();

      const speed = harness.transport.read("MAIN.speed");
      const torque = harness.transport.read("MAIN.torque");
      socket.receive({ op: "result", id: socket.requestId("MAIN.torque"), value: 9 });
      socket.receive({ op: "result", id: socket.requestId("MAIN.speed"), value: 3 });

      await expect(speed).resolves.toBe(3);
      await expect(torque).resolves.toBe(9);
    });

    it("sends a write and settles it on its result", async () => {
      const harness = new Harness();
      const socket = harness.sync();

      const done = harness.transport.write("MAIN.speed", 5n);
      const id = socket.requestId("MAIN.speed");
      expect(socket.sent).toContainEqual({ op: "write", id, path: "MAIN.speed", value: 5n });

      socket.receive({ op: "result", id });
      await expect(done).resolves.toBeUndefined();
    });

    it("rejects with the gateway's error", async () => {
      const harness = new Harness();
      const socket = harness.sync();

      const done = harness.transport.write("MAIN.speed", 5);
      socket.receive({ op: "result", id: socket.requestId("MAIN.speed"), error: "Write denied." });

      await expect(done).rejects.toThrow("Write denied.");
    });

    it("rejects a request whose result does not arrive in time", async () => {
      const harness = new Harness({ requestTimeoutMs: 1000, heartbeatTimeoutMs: 60_000 });
      harness.sync();

      const read = harness.transport.read("MAIN.speed");
      const rejected = expect(read).rejects.toThrow("within 1000 ms");
      vi.advanceTimersByTime(1000);

      await rejected;
    });

    it("rejects at once while the socket is not open", async () => {
      const harness = new Harness();

      await expect(harness.transport.read("MAIN.speed")).rejects.toThrow("Not connected");
    });

    it("rejects open requests when the connection drops", async () => {
      const harness = new Harness();
      const socket = harness.sync();
      const read = harness.transport.read("MAIN.speed");

      socket.drop();

      await expect(read).rejects.toThrow("connection closed");
      expect(harness.transport.state).toBe(ConnectionState.disconnected);
    });
  });

  describe("reconnect", () => {
    it("reconnects on the backoff schedule and restarts it after hello", () => {
      const harness = new Harness({ backoff: new Backoff({ initialMs: 100 }) });
      harness.socket.drop();

      vi.advanceTimersByTime(99);
      expect(harness.sockets).toHaveLength(1);
      vi.advanceTimersByTime(1);
      expect(harness.sockets).toHaveLength(2);
      expect(harness.transport.state).toBe(ConnectionState.connecting);

      harness.socket.drop();
      vi.advanceTimersByTime(199);
      expect(harness.sockets).toHaveLength(2);
      vi.advanceTimersByTime(1);
      expect(harness.sockets).toHaveLength(3);

      harness.sync().drop();
      vi.advanceTimersByTime(100);
      expect(harness.sockets).toHaveLength(4);
    });

    it("resubscribes every active path and delivers one catch-up read of each", async () => {
      const harness = new Harness({ backoff: new Backoff({ initialMs: 100 }) });
      const received: GatewayMessage[] = [];
      harness.transport.onMessage((message) => received.push(message));
      harness.sync();
      harness.transport.send({ op: "subscribe", paths: ["MAIN.speed", "MAIN.torque", "MAIN.mode"] });
      harness.transport.send({ op: "unsubscribe", paths: ["MAIN.mode"] });

      harness.socket.drop();
      vi.advanceTimersByTime(100);
      const socket = harness.sync();
      received.length = 0;

      expect(socket.sent).toEqual([
        { op: "subscribe", paths: ["MAIN.speed", "MAIN.torque"] },
        { op: "read", id: socket.requestId("MAIN.speed"), path: "MAIN.speed" },
        { op: "read", id: socket.requestId("MAIN.torque"), path: "MAIN.torque" },
      ]);

      socket.receive({ op: "result", id: socket.requestId("MAIN.speed"), value: 3 });
      socket.receive({ op: "result", id: socket.requestId("MAIN.torque"), value: 9 });
      await vi.advanceTimersByTimeAsync(0);
      expect(received).toEqual([
        { op: "values", updates: [{ path: "MAIN.speed", seq: catchUpSeq, value: 3 }] },
        { op: "values", updates: [{ path: "MAIN.torque", seq: catchUpSeq, value: 9 }] },
      ]);
    });

    it("sends a subscribe made while disconnected on the next open", () => {
      const harness = new Harness();

      harness.transport.send({ op: "subscribe", paths: ["MAIN.speed"] });
      expect(harness.socket.sent).toEqual([]);

      harness.socket.open();
      expect(harness.socket.sent[0]).toEqual({ op: "subscribe", paths: ["MAIN.speed"] });
    });

    it("drops a catch-up value for a path unsubscribed while it was in flight", async () => {
      const harness = new Harness();
      const received: GatewayMessage[] = [];
      harness.transport.onMessage((message) => received.push(message));
      harness.transport.send({ op: "subscribe", paths: ["MAIN.speed"] });
      const socket = harness.sync();
      received.length = 0;

      harness.transport.send({ op: "unsubscribe", paths: ["MAIN.speed"] });
      socket.receive({ op: "result", id: socket.requestId("MAIN.speed"), value: 3 });
      await vi.advanceTimersByTimeAsync(0);

      expect(received).toEqual([]);
    });

    it("ignores events from a socket it has replaced", () => {
      const harness = new Harness({ backoff: new Backoff({ initialMs: 100 }) });
      const stale = harness.socket;
      stale.drop();
      vi.advanceTimersByTime(100);

      stale.open();
      stale.receive(hello);

      expect(harness.transport.state).toBe(ConnectionState.connecting);
    });
  });

  describe("heartbeat", () => {
    it("pings on the interval while the gateway answers", () => {
      const harness = new Harness({ heartbeatIntervalMs: 1000, heartbeatTimeoutMs: 2500 });
      const socket = harness.sync();

      for (let beat = 0; beat < 5; beat += 1) {
        vi.advanceTimersByTime(1000);
        socket.receive({ op: "pong", t: Date.now() });
      }

      const pings = socket.sent.filter((message) => message.op === "ping");
      expect(pings).toHaveLength(5);
      expect(harness.transport.state).toBe(ConnectionState.live);
    });

    it("drops and reconnects when the gateway goes silent", async () => {
      const harness = new Harness({
        heartbeatIntervalMs: 1000,
        heartbeatTimeoutMs: 2500,
        backoff: new Backoff({ initialMs: 100 }),
      });
      const socket = harness.sync();
      const read = harness.transport.read("MAIN.speed");
      const rejected = expect(read).rejects.toThrow("heartbeat");

      vi.advanceTimersByTime(2000);
      expect(harness.transport.state).toBe(ConnectionState.live);

      vi.advanceTimersByTime(1000);
      await rejected;
      expect(socket.closed).toBe(true);
      expect(harness.transport.state).toBe(ConnectionState.disconnected);

      vi.advanceTimersByTime(100);
      expect(harness.sockets).toHaveLength(2);
    });
  });

  describe("unreadable", () => {
    it("delivers it to the message listeners", () => {
      const harness = new Harness();
      const received: GatewayMessage[] = [];
      const socket = harness.sync();
      harness.transport.onMessage((message) => received.push(message));
      const unreadable: GatewayMessage = { op: "unreadable", path: "MAIN.ref", reason: "No target.", adsError: 1796 };

      socket.receive(unreadable);

      expect(received).toEqual([unreadable]);
    });

    /** A store on a harness whose socket is open, with `MAIN.ref` observed and subscribed. */
    async function observedRef(): Promise<{ harness: Harness; store: PlcStore; socket: FakeWebSocket; stop: () => void }> {
      const harness = new Harness();
      const store = new PlcStore(harness.transport);
      const stop = autorun(() => {
        void store.sample("MAIN.ref");
      });
      await vi.advanceTimersByTimeAsync(0);
      const socket = harness.sync();
      return { harness, store, socket, stop };
    }

    const refused: GatewayMessage = { op: "unreadable", path: "MAIN.ref", reason: "No target.", adsError: 1796 };

    it("leaves the store unreadable when the catch-up read answers after the frame", async () => {
      const { store, socket, stop } = await observedRef();

      socket.receive(refused);
      socket.receive({ op: "result", id: socket.requestId("MAIN.ref"), value: 3 });
      await vi.advanceTimersByTimeAsync(0);

      expect(store.sample("MAIN.ref")?.value).toBe(3);
      expect(store.unreadable("MAIN.ref")).toEqual({ reason: "No target.", adsError: 1796 });
      stop();
    });

    it("leaves the store unreadable when the catch-up read answers before the frame", async () => {
      const { store, socket, stop } = await observedRef();

      socket.receive({ op: "result", id: socket.requestId("MAIN.ref"), value: 3 });
      await vi.advanceTimersByTimeAsync(0);
      socket.receive(refused);

      expect(store.sample("MAIN.ref")?.value).toBe(3);
      expect(store.unreadable("MAIN.ref")).toEqual({ reason: "No target.", adsError: 1796 });
      stop();
    });

    it("clears the store on a live update", async () => {
      const { store, socket, stop } = await observedRef();
      socket.receive(refused);

      socket.receive({ op: "values", updates: [{ path: "MAIN.ref", seq: 1, value: 3 }] });

      expect(store.unreadable("MAIN.ref")).toBeUndefined();
      stop();
    });
  });

  describe("readable", () => {
    it("delivers it and reads the path once, delivering the answer as a catch-up value", async () => {
      const harness = new Harness();
      harness.transport.send({ op: "subscribe", paths: ["MAIN.ref"] });
      const socket = harness.sync();
      const received: GatewayMessage[] = [];
      harness.transport.onMessage((message) => received.push(message));
      const readsBefore = socket.sent.filter((message) => message.op === "read").length;

      socket.receive({ op: "readable", path: "MAIN.ref" });

      expect(socket.sent.filter((message) => message.op === "read")).toHaveLength(readsBefore + 1);

      socket.receive({ op: "result", id: socket.requestId("MAIN.ref"), value: 3 });
      await vi.advanceTimersByTimeAsync(0);

      expect(received).toEqual([
        { op: "readable", path: "MAIN.ref" },
        { op: "values", updates: [{ path: "MAIN.ref", seq: catchUpSeq, value: 3 }] },
      ]);
    });

    it("reads the path again when the gateway rejects the read, until a live update arrives", async () => {
      const harness = new Harness({ heartbeatTimeoutMs: 60_000 });
      harness.transport.send({ op: "subscribe", paths: ["MAIN.ref"] });
      const socket = harness.sync();
      const reads = (): number => socket.sent.filter((message) => message.op === "read").length;
      socket.receive({ op: "readable", path: "MAIN.ref" });
      const readsBefore = reads();

      socket.receive({ op: "result", id: socket.requestId("MAIN.ref"), error: "Timed out." });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(reads()).toBe(readsBefore + 1);

      socket.receive({ op: "result", id: socket.requestId("MAIN.ref"), error: "Timed out." });
      await vi.advanceTimersByTimeAsync(0);
      socket.receive({ op: "values", updates: [{ path: "MAIN.ref", seq: 1, value: 3 }] });
      await vi.advanceTimersByTimeAsync(10_000);

      expect(reads()).toBe(readsBefore + 1);
    });

    it("reads nothing for a path no longer subscribed", () => {
      const harness = new Harness();
      const socket = harness.sync();

      socket.receive({ op: "readable", path: "MAIN.ref" });

      expect(socket.sent).toEqual([]);
    });
  });

  describe("malformed frames", () => {
    it("drops a frame that does not decode, keeps the socket open and delivers the next frame", () => {
      const harness = new Harness();
      const received: GatewayMessage[] = [];
      const socket = harness.sync();
      harness.transport.onMessage((message) => received.push(message));
      const values: GatewayMessage = { op: "values", updates: [{ path: "MAIN.speed", seq: 1, value: 3 }] };

      expect(() => {
        socket.receiveFrame(malformedFrame);
      }).not.toThrow();
      expect(socket.closed).toBe(false);
      expect(harness.transport.state).toBe(ConnectionState.live);

      socket.receive(values);
      expect(received).toEqual([values]);
    });

    it("does not count a frame that does not decode as hearing from the gateway", () => {
      const harness = new Harness({ heartbeatIntervalMs: 1000, heartbeatTimeoutMs: 2500 });
      const socket = harness.sync();

      vi.advanceTimersByTime(2000);
      socket.receiveFrame(malformedFrame);
      expect(harness.transport.state).toBe(ConnectionState.live);

      vi.advanceTimersByTime(1000);
      expect(socket.closed).toBe(true);
      expect(harness.transport.state).toBe(ConnectionState.disconnected);
    });
  });

  describe("close", () => {
    it("closes the socket, rejects open requests and never reconnects", async () => {
      const harness = new Harness();
      const socket = harness.sync();
      const read = harness.transport.read("MAIN.speed");

      harness.transport.close();

      await expect(read).rejects.toThrow("was closed");
      expect(socket.closed).toBe(true);
      expect(harness.transport.state).toBe(ConnectionState.disconnected);

      socket.drop();
      vi.advanceTimersByTime(60_000);
      expect(harness.sockets).toHaveLength(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("cancels a reconnect that is waiting on the backoff", () => {
      const harness = new Harness({ backoff: new Backoff({ initialMs: 100 }) });
      harness.socket.drop();

      harness.transport.close();
      vi.advanceTimersByTime(60_000);

      expect(harness.sockets).toHaveLength(1);
    });
  });
});
