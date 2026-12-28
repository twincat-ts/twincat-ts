/** A message the client sends to the gateway, discriminated on `op`. */
export type ClientMessage =
  | { op: "subscribe"; paths: string[] }
  | { op: "unsubscribe"; paths: string[] }
  | { op: "read"; id: number; path: string }
  | { op: "write"; id: number; path: string; value: unknown }
  | { op: "ping"; t: number };

/** The gateway could not subscribe a path; the client holds this until a live update of the path, a `readable` for it, the next `hello`, or release. */
export interface UnreadableMessage {
  op: "unreadable";
  /** Exact symbol path. */
  path: string;
  /** Why the path could not be subscribed, in words fit to show an operator. */
  reason: string;
  /** The ADS error code, when the failure has one. */
  adsError?: number;
}

/** A notification the gateway reported `unreadable` has opened; it says so outright because a PLC value that stands still may send no update. */
export interface ReadableMessage {
  op: "readable";
  /** Exact symbol path. */
  path: string;
}

/**
 * A message the gateway sends to the client, discriminated on `op`.
 * Each path's `seq` starts at 1, which leaves 0 for a value the client read itself and not a live update.
 */
export type GatewayMessage =
  | { op: "hello"; target: string; symbolVersion: number; typesHash: string }
  | { op: "values"; updates: { path: string; seq: number; value: unknown }[] }
  | { op: "result"; id: number; value?: unknown; error?: string }
  | { op: "status"; plc: "run" | "stop" | "offline"; mismatched: string[] }
  | { op: "pong"; t: number }
  | UnreadableMessage
  | ReadableMessage;
