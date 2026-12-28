import type { GatewayMessage } from "@twincat-ts/protocol";

/** The link between the client and the gateway, as a row's state depends on it. */
export const LinkState = {
  /** Opening or reopening the socket. */
  connecting: "connecting",
  /** Open and in sync with the gateway. */
  live: "live",
  /** Closed, waiting to reconnect. */
  disconnected: "disconnected",
  /** Open, but the generated types no longer match the PLC. */
  mismatched: "mismatched",
} as const;

/** One of the `LinkState` values. */
export type LinkState = (typeof LinkState)[keyof typeof LinkState];

/** The PLC's run state, as the gateway reports it. */
export type PlcRunState = Extract<GatewayMessage, { op: "status" }>["plc"];

/** The gateway link and PLC run state a row's state depends on. */
export interface LinkReader {
  /** The gateway connection's state. */
  readonly state: LinkState;
  /** The PLC's run state, or `undefined` until the gateway reports one. */
  readonly plc: PlcRunState | undefined;
}
