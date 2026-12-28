import type { PlcState, PlcStateListener } from "./plc-state.ts";

/** The PLC's online-change count (`UDINT`), which each online change increments. */
export const onlineChangeCountPath = "TwinCAT_SystemInfoVarList._AppInfo.OnlineChangeCnt";

/** The type name and size behind one symbol path. */
export interface PathTypeInfo {
  /** PLC type name as declared, such as `ST_Motor` or `ARRAY [1..10] OF INT`. */
  readonly typeName: string;
  /** [B] Size of the value in PLC memory. */
  readonly byteSize: number;
}

/** The target's state when a connection opens. */
export interface AdsConnection {
  /** Symbol version of the loaded PLC program. */
  readonly symbolVersion: number;
  /** PLC state at the moment the connection opened. */
  readonly plcState: PlcState;
}

/** Paths split by whether the PLC's types behind them still match the generated ones. */
export interface DriftCheck {
  /** Paths whose symbol, type name and type hashes match. */
  readonly matched: readonly string[];
  /** Paths the PLC no longer has, or whose type name or a type hash differs. */
  readonly mismatched: readonly string[];
}

/** An open ADS notification on one path, returned by `subscribe` and handed back to `unsubscribe`. */
export interface SubscriptionHandle {
  /** Identifies the notification within one `AdsPort`. */
  readonly id: number;
  /** Symbol path the notification watches. */
  readonly path: string;
}

/** Receives a value in the Value Shape. */
export type ValueListener = (value: unknown) => void;

/** Told that a notification delivers nothing more until it is opened again, with the reason. */
export type LostListener = (error: unknown) => void;

/** Receives the PLC's online-change count after each increment. */
export type OnlineChangeListener = (count: number) => void;

/** Removes the listener it was returned for. */
export type RemoveListener = () => void;

/**
 * The gateway's only view of one ADS target. Values crossing it are already in the Value Shape.
 * Paths are exact symbol paths as `formatPath` writes them, such as `GVL.m[1,2].x`.
 */
export interface AdsPort {
  /** Opens the connection and reports the target's state; rejects when the target cannot be reached. */
  connect(): Promise<AdsConnection>;

  /** Closes the connection and releases every notification. */
  disconnect(): Promise<void>;

  /** The current value at `path`; rejects when the PLC has no such symbol or the path is mismatched. */
  read(path: string): Promise<unknown>;

  /** Writes `value` to `path`; rejects when the PLC has no such symbol or the path is mismatched. */
  write(path: string, value: unknown): Promise<void>;

  /**
   * Opens an on-change notification on `path`, rejecting a mismatched one; `onValue` receives the current value first, then each change.
   * @param path Symbol path to watch.
   * @param cycleTimeMs Cycle time at which the PLC checks the value for a change.
   * @param onValue Receives each value.
   * @param onLost Called when the path's reference loses its target, after which `onValue` hears nothing more; the handle still has to be released.
   */
  subscribe(
    path: string,
    cycleTimeMs: number,
    onValue: ValueListener,
    onLost?: LostListener,
  ): Promise<SubscriptionHandle>;

  /**
   * Opens the notification of up to `limit` unset `REFERENCE TO` members inside the open subscriptions, taking turns across calls.
   * One that has gained a target delivers its struct's value; one still unset stays for a later turn.
   */
  retryUnsetMembers(limit: number): Promise<void>;

  /** Releases a notification; resolves for one the target has already dropped. */
  unsubscribe(handle: SubscriptionHandle): Promise<void>;

  /**
   * Checks each of `paths` against the generated types, fetching each live type once.
   * Until the next connect or online change, a mismatched path has no notification and its reads and writes reject.
   */
  checkPaths(paths: readonly string[]): Promise<DriftCheck>;

  /** Opens this connection's notification on the online-change count; `unsubscribe` releases it. */
  watchOnlineChanges(listener: OnlineChangeListener): Promise<SubscriptionHandle>;

  /** Calls `listener` on each PLC-state transition while connected, including the drop to offline. */
  onPlcState(listener: PlcStateListener): RemoveListener;
}
