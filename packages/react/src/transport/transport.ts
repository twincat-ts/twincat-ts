import type { ClientMessage, GatewayMessage } from "@twincat-ts/protocol";

import type { ConnectionState } from "./connection-state.ts";

/** A client message the store sends itself; the transport owns request ids and the heartbeat. */
export type SubscriptionMessage = Extract<ClientMessage, { op: "subscribe" | "unsubscribe" }>;

/** Removes the listener it was returned for. */
export type Unlisten = () => void;

/** The store's view of the gateway connection: messages out, messages in, connection state. */
export interface Transport {
  /** The current connection state; `connecting` until the first sync. */
  readonly state: ConnectionState;

  /** Sends a subscribe or unsubscribe to the gateway. */
  send(message: SubscriptionMessage): void;

  /** The value at `path`, read once; rejects on a gateway error or a failed request. */
  read(path: string): Promise<unknown>;

  /** Writes `value` to `path`; rejects on a gateway error or a failed request. */
  write(path: string, value: unknown): Promise<void>;

  /** Calls `listener` with every message from the gateway. */
  onMessage(listener: (message: GatewayMessage) => void): Unlisten;

  /** Calls `listener` with each new connection state. */
  onStateChange(listener: (state: ConnectionState) => void): Unlisten;
}
