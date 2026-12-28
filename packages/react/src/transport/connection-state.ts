/** The link between the client and the gateway, as the UI must show it. */
export const ConnectionState = {
  /** Opening or reopening the socket; no value from the gateway is current. */
  connecting: "connecting",
  /** Open and in sync with the gateway; values it delivers are live PLC values. */
  live: "live",
  /** Closed, waiting to reconnect; every value held is stale. */
  disconnected: "disconnected",
  /** Open, but the generated types no longer match the PLC, so values are not decoded. */
  mismatched: "mismatched",
} as const;

/** One of the `ConnectionState` values. */
export type ConnectionState = (typeof ConnectionState)[keyof typeof ConnectionState];

/** The state every transport starts in, so nothing it holds before the first sync reads as live. */
export const initialConnectionState: ConnectionState = ConnectionState.connecting;

/** Whether values delivered in `state` are current PLC values. */
export function isLive(state: ConnectionState): state is typeof ConnectionState.live {
  return state === ConnectionState.live;
}
