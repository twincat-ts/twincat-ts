import type { ClientMessage, GatewayMessage } from "@twincat-ts/protocol";

/** The app-level heartbeat a client sends, carrying its clock time. */
export type PingMessage = Extract<ClientMessage, { op: "ping" }>;

/** The gateway's answer to a `ping`. */
export type PongMessage = Extract<GatewayMessage, { op: "pong" }>;

/** The `pong` that answers `ping`, echoing the client's clock time so it can measure the round trip. */
export function answerPing(ping: PingMessage): PongMessage {
  return { op: "pong", t: ping.t };
}
