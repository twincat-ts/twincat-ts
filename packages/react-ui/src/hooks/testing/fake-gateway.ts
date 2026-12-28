import type { ClientMessage, GatewayMessage } from "@twincat-ts/protocol";
import { connect, ConnectionState, createRoot, type LeafNode, type StructNode, type Transport } from "@twincat-ts/react";

/** The tree `connectFakeGateway` connects: one leaf, `MAIN.speed`. */
export interface FakeTree {
  readonly MAIN: StructNode<{ readonly speed: number }, { speed: LeafNode<number> }>;
}

const lreal = { comment: undefined, attributes: {}, type: { name: "LREAL", comment: undefined, attributes: {} } };

const descriptor = {
  members: [{ kind: "struct", segment: "MAIN", meta: lreal, members: [{ kind: "leaf", segment: "speed", meta: lreal }] }],
} as const;

const hello: GatewayMessage = { op: "hello", target: "127.0.0.1.1.1:851", symbolVersion: 1, typesHash: "" };

/** A gateway a test plays by hand through the public `connect`, so the hooks run on a real store and real nodes. */
export class FakeGateway implements Transport {
  state: ConnectionState = ConnectionState.connecting;
  /** Every subscribe and unsubscribe the store sent, oldest first. */
  readonly sent: ClientMessage[] = [];
  /** The values written, oldest first. */
  readonly writes: unknown[] = [];
  readonly #messageListeners = new Set<(message: GatewayMessage) => void>();
  readonly #stateListeners = new Set<(state: ConnectionState) => void>();
  #seq = 0;

  send(message: ClientMessage): void {
    this.sent.push(message);
  }

  read(path: string): Promise<unknown> {
    return Promise.reject(new Error(`The fake gateway reads nothing: ${path}.`));
  }

  write(_path: string, value: unknown): Promise<void> {
    this.writes.push(value);
    return Promise.resolve();
  }

  onMessage(listener: (message: GatewayMessage) => void): () => void {
    this.#messageListeners.add(listener);
    return () => {
      this.#messageListeners.delete(listener);
    };
  }

  onStateChange(listener: (state: ConnectionState) => void): () => void {
    this.#stateListeners.add(listener);
    return () => {
      this.#stateListeners.delete(listener);
    };
  }

  /** Moves the socket to `state`. */
  moveTo(state: ConnectionState): void {
    this.state = state;
    for (const listener of [...this.#stateListeners]) {
      listener(state);
    }
  }

  /** Opens a session on a running PLC: a `hello`, then `status`. */
  startSession(): void {
    this.moveTo(ConnectionState.live);
    this.emit(hello);
    this.emit({ op: "status", plc: "run", mismatched: [] });
  }

  /** Delivers `value` for `path`, with the next sequence number. */
  deliver(path: string, value: unknown): void {
    this.#seq += 1;
    this.emit({ op: "values", updates: [{ path, seq: this.#seq, value }] });
  }

  /** Delivers `message` as if the gateway sent it. */
  emit(message: GatewayMessage): void {
    for (const listener of [...this.#messageListeners]) {
      listener(message);
    }
  }
}

/** A fresh tree connected to a fresh `FakeGateway` as the app's one connection. */
export function connectFakeGateway(): { readonly plc: FakeTree; readonly gateway: FakeGateway } {
  const plc = createRoot<FakeTree>(descriptor);
  const gateway = new FakeGateway();
  connect(plc, { transport: gateway });
  return { plc, gateway };
}
