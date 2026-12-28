import { once } from "node:events";

import { decode, encode, type ClientMessage, type GatewayMessage } from "@twincat-ts/protocol";
import { WebSocket, type RawData } from "ws";

/** A gateway message with the op `Op`. */
export type MessageOf<Op extends GatewayMessage["op"]> = Extract<GatewayMessage, { op: Op }>;

interface Waiter {
  readonly accepts: (message: GatewayMessage) => boolean;
  readonly resolve: (message: GatewayMessage) => void;
}

/** A real websocket client for tests that queues each decoded gateway message until a test takes it. */
export class TestClient {
  /** Close code the gateway closed the connection with, once it has. */
  closeCode: number | undefined;

  private readonly socket: WebSocket;
  private readonly inbox: GatewayMessage[] = [];
  private readonly waiters: Waiter[] = [];

  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.on("message", (data) => {
      this.receive(data);
    });
    socket.on("close", (code) => {
      this.closeCode = code;
    });
  }

  /** A client connected to the gateway on `port` of the loopback interface, as a page from `origin` when given; rejects when refused. */
  static async connect(port: number, origin?: string): Promise<TestClient> {
    const client = new TestClient(new WebSocket(`ws://127.0.0.1:${String(port)}`, { origin }));
    await once(client.socket, "open");
    return client;
  }

  /** Messages received and not yet taken, oldest first. */
  get pending(): readonly GatewayMessage[] {
    return this.inbox;
  }

  /** Sends `message` as one frame. */
  send(message: ClientMessage): void {
    this.socket.send(encode(message));
  }

  /** Sends `bytes` as one frame, unchanged. */
  sendRaw(bytes: Uint8Array): void {
    this.socket.send(bytes);
  }

  /** The oldest message not yet taken, waiting for one when there is none. */
  take(): Promise<GatewayMessage> {
    return this.waitFor(isGatewayMessage);
  }

  /** The oldest message with `op` not yet taken, waiting for one when there is none. */
  next<Op extends GatewayMessage["op"]>(op: Op): Promise<MessageOf<Op>> {
    return this.waitFor((message): message is MessageOf<Op> => message.op === op);
  }

  /** Closes the connection and resolves once it is closed. */
  async close(): Promise<void> {
    if (this.socket.readyState === WebSocket.CLOSED) {
      return;
    }

    const closed = once(this.socket, "close");
    this.socket.close();
    await closed;
  }

  /** Resolves once the gateway has closed the connection. */
  async closedByGateway(): Promise<void> {
    if (this.socket.readyState === WebSocket.CLOSED) {
      return;
    }

    await once(this.socket, "close");
  }

  private waitFor<T extends GatewayMessage>(accepts: (message: GatewayMessage) => message is T): Promise<T> {
    const queued = this.inbox.find(accepts);
    if (queued !== undefined) {
      this.inbox.splice(this.inbox.indexOf(queued), 1);
      return Promise.resolve(queued);
    }

    return new Promise((resolve) => {
      this.waiters.push({
        accepts,
        resolve: (message) => {
          if (accepts(message)) {
            resolve(message);
          }
        },
      });
    });
  }

  private receive(data: RawData): void {
    const bytes = Array.isArray(data) ? Buffer.concat(data) : new Uint8Array(data);
    const message = decode(bytes) as GatewayMessage;
    const index = this.waiters.findIndex((waiter) => waiter.accepts(message));
    const [waiter] = index === -1 ? [] : this.waiters.splice(index, 1);
    if (waiter === undefined) {
      this.inbox.push(message);
      return;
    }

    waiter.resolve(message);
  }
}

/** True for any decoded map with an `op`, so `take` accepts every message. */
function isGatewayMessage(value: unknown): value is GatewayMessage {
  return typeof value === "object" && value !== null && "op" in value;
}
