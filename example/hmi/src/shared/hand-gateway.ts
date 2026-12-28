import type { GatewayMessage } from "@twincat-ts/protocol";
import { ConnectionState, type Transport } from "@twincat-ts/react";

const hello: GatewayMessage = { op: "hello", target: "127.0.0.1.1.1:851", symbolVersion: 1, typesHash: "" };

/** A gateway the test plays by hand under the app's real `connect`. */
export class HandGateway implements Transport {
  state: ConnectionState = ConnectionState.connecting;
  readonly #messageListeners = new Set<(message: GatewayMessage) => void>();
  readonly #stateListeners = new Set<(state: ConnectionState) => void>();

  send(): void {
    return undefined;
  }

  read(path: string): Promise<unknown> {
    return Promise.reject(new Error(`The hand gateway reads nothing: ${path}.`));
  }

  write(): Promise<void> {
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

  emit(message: GatewayMessage): void {
    for (const listener of [...this.#messageListeners]) {
      listener(message);
    }
  }
}
