import type { TypeLayout } from "@twincat-ts/protocol";

import type { AdsConnection, RemoveListener } from "../ads-port.ts";
import type { PlcStateListener } from "../plc-state.ts";

/** The PLC's own description of the symbol at one path. */
export interface RawSymbolInfo {
  /** PLC type name with library namespaces joined away, as the layout table spells it, such as `AXIS_REF`. */
  readonly typeName: string;
  /** [B] Size of the value in PLC memory. */
  readonly byteSize: number;
}

/** An open raw notification on one path, returned by `subscribe` and handed back to `unsubscribe`. */
export interface RawSubscription {
  /** Identifies the notification within one `RawAds`. */
  readonly id: number;
  /** Symbol path the notification watches. */
  readonly path: string;
}

/** Receives a value's raw bytes, little-endian as the PLC stores them; none when a reference lost its target, after which the notification never fires again. */
export type RawDataListener = (data: Uint8Array) => void;

/** Called when the connection drops without a `disconnect`. */
export type ConnectionLostListener = () => void;

/**
 * The gateway's byte-level view of one ADS target; values cross it as raw bytes and nothing decodes them.
 * Paths are exact symbol paths as `formatPath` writes them. A dropped connection ends every notification.
 */
export interface RawAds {
  /** Opens the connection and reports the target's state; rejects when the target cannot be reached. */
  connect(): Promise<AdsConnection>;

  /** Releases every notification and handle, then closes the connection. */
  disconnect(): Promise<void>;

  /** The `byteSize` bytes at `path`; rejects when the PLC has no such symbol. */
  read(path: string, byteSize: number): Promise<Uint8Array>;

  /** Writes `data` to `path`, exactly `data.length` bytes; rejects when the PLC has no such symbol. */
  write(path: string, data: Uint8Array): Promise<void>;

  /**
   * Opens an on-change notification on `path`; `onData` receives the current bytes first, then each change.
   * @param path Symbol path to watch.
   * @param byteSize [B] Size of the value at `path`.
   * @param cycleTimeMs Cycle time at which the PLC checks the value for a change.
   * @param onData Receives each value's bytes.
   */
  subscribe(path: string, byteSize: number, cycleTimeMs: number, onData: RawDataListener): Promise<RawSubscription>;

  /** Releases a notification; resolves for one the target or a dropped connection has already ended. */
  unsubscribe(subscription: RawSubscription): Promise<void>;

  /** The symbol at `path`, or undefined when the PLC has no such symbol. */
  symbolInfo(path: string): Promise<RawSymbolInfo | undefined>;

  /** The PLC's current layout of `typeName`, never a cached copy; undefined for an elementary type or one the PLC lacks. */
  typeLayout(typeName: string): Promise<TypeLayout | undefined>;

  /** Calls `listener` on each PLC-state transition while connected, including the drop to offline. */
  onPlcState(listener: PlcStateListener): RemoveListener;

  /** Calls `listener` each time the connection drops without a `disconnect`. */
  onConnectionLost(listener: ConnectionLostListener): RemoveListener;
}
