import { type ClientMessage, decode, encode, type GatewayMessage } from "@twincat-ts/protocol";

import { Backoff } from "./backoff.ts";
import { catchUpSeq, CatchUpReads } from "./catch-up-reads.ts";
import { ConnectionState, initialConnectionState } from "./connection-state.ts";
import { PendingRequests } from "./pending-requests.ts";
import type { SubscriptionMessage, Transport, Unlisten } from "./transport.ts";

/** The part of the browser `WebSocket` that `GatewaySocket` uses. */
export interface WebSocketLike {
  /** How binary frames arrive; `GatewaySocket` sets `arraybuffer`. */
  binaryType: BinaryType;
  send(data: Uint8Array<ArrayBuffer>): void;
  close(): void;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
}

/** Where `GatewaySocket` connects and how it times requests, heartbeats and reconnects. */
export interface GatewaySocketOptions {
  /** The gateway's websocket URL, such as `ws://localhost:8080`. */
  url: string;
  /** Opens a socket to `url`; the browser `WebSocket` by default. */
  createSocket?: (url: string) => WebSocketLike;
  /** Time a `read` or `write` waits for its result before it rejects. */
  requestTimeoutMs?: number;
  /** Time between heartbeat pings while the socket is open. */
  heartbeatIntervalMs?: number;
  /** Silence from the gateway after which the socket counts as dead and reconnects. */
  heartbeatTimeoutMs?: number;
  /** The reconnect delay schedule. */
  backoff?: Backoff;
}

/** Every op the gateway sends; a new `GatewayMessage` op fails to compile here until this client handles it. */
const knownOps: Record<GatewayMessage["op"], true> = {
  hello: true,
  values: true,
  result: true,
  status: true,
  pong: true,
  unreadable: true,
  readable: true,
};

/**
 * The `Transport` over a browser `WebSocket` carrying msgpack frames.
 * It reconnects with backoff, resubscribes and catch-up reads every active path, catch-up reads a path that turns `readable`, and pings to detect a dead link.
 */
export class GatewaySocket implements Transport {
  readonly #url: string;
  readonly #createSocket: (url: string) => WebSocketLike;
  readonly #heartbeatIntervalMs: number;
  readonly #heartbeatTimeoutMs: number;
  readonly #backoff: Backoff;
  readonly #requests: PendingRequests;
  readonly #activePaths = new Set<string>();
  readonly #catchUps: CatchUpReads;
  readonly #messageListeners = new Set<(message: GatewayMessage) => void>();
  readonly #stateListeners = new Set<(state: ConnectionState) => void>();
  #state: ConnectionState = initialConnectionState;
  #socket: WebSocketLike | undefined;
  #open = false;
  #closed = false;
  #lastHeardAt = 0;
  #heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  #reconnectTimer: ReturnType<typeof setTimeout> | undefined;

  /** Opens the first connection at once. */
  constructor(options: GatewaySocketOptions) {
    this.#url = options.url;
    this.#createSocket = options.createSocket ?? ((url) => new WebSocket(url));
    this.#heartbeatIntervalMs = options.heartbeatIntervalMs ?? 2_000;
    this.#heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? 5_000;
    this.#backoff = options.backoff ?? new Backoff();
    this.#requests = new PendingRequests(options.requestTimeoutMs ?? 5_000);
    this.#catchUps = new CatchUpReads({
      read: (path) => this.read(path),
      deliver: (path, value) => {
        this.#emit({ op: "values", updates: [{ path, seq: catchUpSeq, value }] });
      },
    });
    this.#connect();
  }

  get state(): ConnectionState {
    return this.#state;
  }

  /** Paths subscribed and not since unsubscribed; each is resubscribed after a reconnect. */
  get activePaths(): ReadonlySet<string> {
    return this.#activePaths;
  }

  send(message: SubscriptionMessage): void {
    for (const path of message.paths) {
      if (message.op === "subscribe") {
        this.#activePaths.add(path);
      } else {
        this.#activePaths.delete(path);
        this.#catchUps.cancel(path);
      }
    }

    if (this.#open) {
      this.#transmit(message);
    }
  }

  read(path: string): Promise<unknown> {
    return this.#request((id) => ({ op: "read", id, path }));
  }

  async write(path: string, value: unknown): Promise<void> {
    await this.#request((id) => ({ op: "write", id, path, value }));
  }

  /** Delivers `hello`, `values`, `status`, `unreadable` and `readable`; request results and pongs stay inside the transport. */
  onMessage(listener: (message: GatewayMessage) => void): Unlisten {
    this.#messageListeners.add(listener);
    return () => {
      this.#messageListeners.delete(listener);
    };
  }

  onStateChange(listener: (state: ConnectionState) => void): Unlisten {
    this.#stateListeners.add(listener);
    return () => {
      this.#stateListeners.delete(listener);
    };
  }

  /** Closes the connection for good: no reconnect, and every open request rejects. */
  close(): void {
    this.#closed = true;
    clearTimeout(this.#reconnectTimer);
    this.#drop(new Error("The gateway connection was closed."));
  }

  #connect(): void {
    const socket = this.#createSocket(this.#url);
    socket.binaryType = "arraybuffer";
    socket.onopen = () => {
      this.#handleOpen(socket);
    };
    socket.onmessage = (event) => {
      this.#handleFrame(socket, event.data);
    };
    socket.onclose = () => {
      if (socket === this.#socket) {
        this.#drop(new Error("The gateway connection closed."));
      }
    };
    this.#socket = socket;
    this.#setState(ConnectionState.connecting);
  }

  #handleOpen(socket: WebSocketLike): void {
    if (socket !== this.#socket) {
      return;
    }

    this.#open = true;
    this.#lastHeardAt = Date.now();
    this.#heartbeatTimer = setInterval(() => {
      this.#beat();
    }, this.#heartbeatIntervalMs);
    this.#resubscribe();
  }

  #resubscribe(): void {
    const paths = [...this.#activePaths];
    if (paths.length === 0) {
      return;
    }

    this.#transmit({ op: "subscribe", paths });
    for (const path of paths) {
      this.#catchUps.start(path);
    }
  }

  #handleFrame(socket: WebSocketLike, data: unknown): void {
    if (socket !== this.#socket || !(data instanceof ArrayBuffer)) {
      return;
    }

    const message = decodeFrame(data);
    if (message === undefined) {
      return;
    }

    this.#lastHeardAt = Date.now();
    switch (message.op) {
      case "result":
        this.#requests.settle(message);
        return;
      case "pong":
        return;
      case "hello":
        this.#backoff.reset();
        this.#setState(ConnectionState.live);
        this.#emit(message);
        return;
      case "readable":
        this.#emit(message);
        this.#catchUpReopened(message.path);
        return;
      case "values":
        this.#emit(message);
        for (const { path } of message.updates) {
          this.#catchUps.settle(path);
        }

        return;
      case "unreadable":
        // A read says nothing about the notification, so one in flight still answers, and the next `readable` starts another.
        this.#catchUps.settle(message.path);
        this.#emit(message);
        return;
      default:
        this.#emit(message);
    }
  }

  // The value may have moved while the notification was shut, and a reopened one is not relied on to send it again.
  #catchUpReopened(path: string): void {
    if (this.#activePaths.has(path)) {
      this.#catchUps.startRetrying(path);
    }
  }

  #beat(): void {
    if (Date.now() - this.#lastHeardAt >= this.#heartbeatTimeoutMs) {
      this.#drop(new Error("The gateway stopped answering the heartbeat."));
      return;
    }

    this.#transmit({ op: "ping", t: Date.now() });
  }

  #drop(error: Error): void {
    const socket = this.#socket;
    this.#socket = undefined;
    this.#open = false;
    clearInterval(this.#heartbeatTimer);
    socket?.close();
    this.#catchUps.cancelAll();
    this.#requests.rejectAll(error);
    this.#setState(ConnectionState.disconnected);

    if (this.#closed) {
      return;
    }

    this.#reconnectTimer = setTimeout(() => {
      this.#connect();
    }, this.#backoff.next());
  }

  #request(build: (id: number) => ClientMessage): Promise<unknown> {
    if (!this.#open) {
      return Promise.reject(new Error("Not connected to the gateway."));
    }

    const { id, promise } = this.#requests.open();
    this.#transmit(build(id));
    return promise;
  }

  #transmit(message: ClientMessage): void {
    // `WebSocket.send` takes no view that may sit on a `SharedArrayBuffer`, so copy into a plain one.
    const frame = encode(message).slice();
    this.#socket?.send(frame);
  }

  #emit(message: GatewayMessage): void {
    // Copy first, so a listener that unlistens during delivery does not skip the next one.
    for (const listener of [...this.#messageListeners]) {
      listener(message);
    }
  }

  #setState(state: ConnectionState): void {
    if (state === this.#state) {
      return;
    }

    this.#state = state;
    for (const listener of [...this.#stateListeners]) {
      listener(state);
    }
  }
}

/** The gateway message in `data`, or `undefined` when the frame is not valid msgpack or not a message this client knows. */
function decodeFrame(data: ArrayBuffer): GatewayMessage | undefined {
  let frame: unknown;
  try {
    frame = decode(data);
  } catch {
    return undefined;
  }

  return isGatewayMessage(frame) ? frame : undefined;
}

/** Whether a decoded frame has the shape of a gateway message this client knows. */
function isGatewayMessage(frame: unknown): frame is GatewayMessage {
  if (typeof frame !== "object" || frame === null || !("op" in frame)) {
    return false;
  }

  return typeof frame.op === "string" && Object.hasOwn(knownOps, frame.op);
}
