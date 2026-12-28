import { once } from "node:events";

import { decode, encode, type ClientMessage, type GatewayMessage } from "@twincat-ts/protocol";
import { WebSocket, type RawData } from "ws";

/** A gateway message with the op `Op`. */
type MessageOf<Op extends GatewayMessage["op"]> = Extract<GatewayMessage, { op: Op }>;

/** The `hello` the gateway sends first. */
export type HelloMessage = MessageOf<"hello">;

/** A `status` the gateway sends on connect and on each PLC state change. */
export type StatusMessage = MessageOf<"status">;

/** The news that a path's notification failed to open. */
export type UnreadableMessage = MessageOf<"unreadable">;

/** The news that a path's notification opened after a failure. */
export type ReadableMessage = MessageOf<"readable">;

/** One update of one path, as a `values` frame carried it. */
export interface ReceivedValue {
  /** Per-path sequence number the gateway stamped. */
  readonly seq: number;
  readonly value: unknown;
}

/** A pending wait, checked against what has arrived after each frame. */
interface Waiter {
  /** True once the wait is over. */
  settle(): boolean;
}

/** An answer the client waits for, keyed by request id. */
interface PendingRequest {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
}

/** A websocket client of a running gateway, speaking `@twincat-ts/protocol` messages as a browser would. */
export class LiveClient {
  readonly #socket: WebSocket;
  readonly #hellos: HelloMessage[] = [];
  readonly #statuses: StatusMessage[] = [];
  readonly #unreadables: UnreadableMessage[] = [];
  readonly #readables: ReadableMessage[] = [];
  readonly #values = new Map<string, ReceivedValue[]>();
  readonly #requests = new Map<number, PendingRequest>();
  readonly #waiters = new Set<Waiter>();
  #nextId = 1;

  private constructor(socket: WebSocket) {
    this.#socket = socket;
    socket.on("message", (data) => {
      this.#receive(data);
    });
  }

  /** A client connected to the gateway listening on `port` of the loopback interface. */
  static async connect(port: number): Promise<LiveClient> {
    const client = new LiveClient(new WebSocket(`ws://127.0.0.1:${String(port)}`));
    await once(client.#socket, "open");
    return client;
  }

  /** Every `status` received, oldest first. */
  get statuses(): readonly StatusMessage[] {
    return this.#statuses;
  }

  /** Every update received for `path`, oldest first. */
  received(path: string): readonly ReceivedValue[] {
    return this.#values.get(path) ?? [];
  }

  /** Every `unreadable` received for `path`, oldest first. */
  unreadables(path: string): readonly UnreadableMessage[] {
    return this.#unreadables.filter((message) => message.path === path);
  }

  /** Every `readable` received for `path`, oldest first. */
  readables(path: string): readonly ReadableMessage[] {
    return this.#readables.filter((message) => message.path === path);
  }

  /** Asks the gateway to push updates of `paths`. */
  subscribe(paths: readonly string[]): void {
    this.#send({ op: "subscribe", paths: [...paths] });
  }

  /** The value the gateway reads at `path`; rejects with the gateway's error. */
  read(path: string): Promise<unknown> {
    const id = this.#takeId();
    this.#send({ op: "read", id, path });
    return this.#answer(id);
  }

  /** Writes `value` to `path` through the gateway; rejects with the gateway's error. */
  async write(path: string, value: unknown): Promise<void> {
    const id = this.#takeId();
    this.#send({ op: "write", id, path, value });
    await this.#answer(id);
  }

  /** The first `hello`, waiting for it when none has arrived. */
  hello(): Promise<HelloMessage> {
    return this.#waitFor(() => this.#hellos[0]);
  }

  /** The first update of `path` past the first `skip` that `accepts` takes, waiting for one when none has arrived. */
  valueAfter(path: string, skip: number, accepts: (value: unknown) => boolean): Promise<ReceivedValue> {
    return this.#waitFor(() => this.received(path).slice(skip).find((update) => accepts(update.value)));
  }

  /** The first `status` past the first `skip` that reports `plc`, waiting for one when none has arrived. */
  statusAfter(skip: number, plc: StatusMessage["plc"]): Promise<StatusMessage> {
    return this.#waitFor(() => this.#statuses.slice(skip).find((status) => status.plc === plc));
  }

  /** The first `unreadable` of `path` past the first `skip`, waiting for one when none has arrived. */
  unreadableAfter(path: string, skip: number): Promise<UnreadableMessage> {
    return this.#waitFor(() => this.unreadables(path)[skip]);
  }

  /** The first `readable` of `path` past the first `skip`, waiting for one when none has arrived. */
  readableAfter(path: string, skip: number): Promise<ReadableMessage> {
    return this.#waitFor(() => this.readables(path)[skip]);
  }

  /** Closes the connection and resolves once it is closed. */
  async close(): Promise<void> {
    if (this.#socket.readyState === WebSocket.CLOSED) {
      return;
    }

    const closed = once(this.#socket, "close");
    this.#socket.close();
    await closed;
  }

  #takeId(): number {
    const id = this.#nextId;
    this.#nextId += 1;
    return id;
  }

  #send(message: ClientMessage): void {
    this.#socket.send(encode(message));
  }

  #answer(id: number): Promise<unknown> {
    return new Promise((resolve, reject) => {
      this.#requests.set(id, { resolve, reject });
    });
  }

  /** Resolves with what `find` finds, checking again after each frame until it finds something. */
  #waitFor<T>(find: () => T | undefined): Promise<T> {
    return new Promise((resolve) => {
      const waiter: Waiter = {
        settle: () => {
          const found = find();
          if (found === undefined) {
            return false;
          }

          resolve(found);
          return true;
        },
      };
      if (!waiter.settle()) {
        this.#waiters.add(waiter);
      }
    });
  }

  #receive(data: RawData): void {
    const bytes = Array.isArray(data) ? Buffer.concat(data) : new Uint8Array(data);
    const message = decode(bytes) as GatewayMessage;
    this.#keep(message);
    for (const waiter of this.#waiters) {
      if (waiter.settle()) {
        this.#waiters.delete(waiter);
      }
    }
  }

  #keep(message: GatewayMessage): void {
    switch (message.op) {
      case "hello": {
        this.#hellos.push(message);
        break;
      }
      case "status": {
        this.#statuses.push(message);
        break;
      }
      case "values": {
        for (const { path, seq, value } of message.updates) {
          const updates = this.#values.get(path) ?? [];
          updates.push({ seq, value });
          this.#values.set(path, updates);
        }

        break;
      }
      case "result": {
        this.#settleRequest(message);
        break;
      }
      case "unreadable": {
        this.#unreadables.push(message);
        break;
      }
      case "readable": {
        this.#readables.push(message);
        break;
      }
      case "pong": {
        break;
      }
    }
  }

  #settleRequest(result: MessageOf<"result">): void {
    const request = this.#requests.get(result.id);
    this.#requests.delete(result.id);
    if (result.error === undefined) {
      request?.resolve(result.value);
      return;
    }

    request?.reject(new Error(result.error));
  }
}
