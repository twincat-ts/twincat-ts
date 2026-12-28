import { parsePath, type TypeLayout } from "@twincat-ts/protocol";

import type { AdsConnection, RemoveListener } from "../ads-port.ts";
import { PlcState, PlcStateChange, type PlcStateListener } from "../plc-state.ts";
import type {
  ConnectionLostListener,
  RawAds,
  RawDataListener,
  RawSubscription,
  RawSymbolInfo,
} from "./raw-ads.ts";

/** A symbol the fake PLC holds. */
export interface FakeRawSymbol {
  /** PLC type name as `symbolInfo` reports it. */
  readonly typeName: string;
  /** Current bytes; their length is the symbol's size. */
  readonly bytes: Uint8Array;
}

/** A `RawAds` operation whose next call `rejectNext` can fail. */
export type FakeRawOperation = "connect" | "read" | "write" | "subscribe" | "unsubscribe" | "symbolInfo" | "typeLayout";

/** A notification the fake holds open. */
export interface FakeRawSubscription extends RawSubscription {
  /** [B] Size the subscriber asked for. */
  readonly byteSize: number;
  /** Cycle time the subscriber asked for. */
  readonly cycleTimeMs: number;
}

/** A write the fake accepted. */
export interface FakeRawWrite {
  /** Symbol path written. */
  readonly path: string;
  /** Bytes written. */
  readonly data: Uint8Array;
}

/** Starting state of a `FakeRawAds`. */
export interface FakeRawAdsOptions {
  /** Symbol version `connect` reports; 1 when omitted. */
  readonly symbolVersion?: number;
  /** PLC state at construction; `run` when omitted. */
  readonly plcState?: PlcState;
}

interface OpenSubscription extends FakeRawSubscription {
  readonly onData: RawDataListener;
}

/**
 * An in-memory `RawAds` that tests script with symbols, raw bytes, type layouts and PLC-state changes.
 * Each path is an independent symbol, so writing `MAIN.st.x` leaves the bytes at `MAIN.st` unchanged.
 */
export class FakeRawAds implements RawAds {
  /** Writes the fake accepted, oldest first. */
  readonly writes: FakeRawWrite[] = [];

  readonly #symbols = new Map<string, FakeRawSymbol>();
  readonly #layouts = new Map<string, TypeLayout>();
  readonly #subscriptions = new Map<number, OpenSubscription>();
  readonly #rejections = new Map<FakeRawOperation, Error>();
  readonly #plcStateListeners = new Set<PlcStateListener>();
  readonly #lostListeners = new Set<ConnectionLostListener>();
  #nextSubscriptionId = 1;
  #connected = false;
  #state: PlcState;
  #symbolVersion: number;

  constructor(options: FakeRawAdsOptions = {}) {
    this.#state = options.plcState ?? PlcState.run;
    this.#symbolVersion = options.symbolVersion ?? 1;
  }

  /** True between a successful `connect` and the next `disconnect` or dropped connection. */
  get connected(): boolean {
    return this.#connected;
  }

  get plcState(): PlcState {
    return this.#state;
  }

  connect(): Promise<AdsConnection> {
    return this.#settle("connect", () => {
      if (this.#state === PlcState.offline) {
        throw new Error("The target is offline.");
      }

      this.#connected = true;
      return { symbolVersion: this.#symbolVersion, plcState: this.#state };
    });
  }

  disconnect(): Promise<void> {
    this.#connected = false;
    this.#subscriptions.clear();
    return Promise.resolve();
  }

  read(path: string, byteSize: number): Promise<Uint8Array> {
    return this.#settle("read", () => this.#sized(path, byteSize).bytes.slice());
  }

  write(path: string, data: Uint8Array): Promise<void> {
    return this.#settle("write", () => {
      this.#sized(path, data.length);
      this.setBytes(path, data);
      this.writes.push({ path, data: data.slice() });
    });
  }

  subscribe(path: string, byteSize: number, cycleTimeMs: number, onData: RawDataListener): Promise<RawSubscription> {
    return this.#settle("subscribe", () => {
      this.#sized(path, byteSize);
      const id = this.#nextSubscriptionId;
      this.#nextSubscriptionId += 1;
      this.#subscriptions.set(id, { id, path, byteSize, cycleTimeMs, onData });
      queueMicrotask(() => {
        this.#deliverCurrent(id);
      });
      return { id, path };
    });
  }

  unsubscribe(subscription: RawSubscription): Promise<void> {
    return this.#settle("unsubscribe", () => {
      this.#subscriptions.delete(subscription.id);
    });
  }

  symbolInfo(path: string): Promise<RawSymbolInfo | undefined> {
    return this.#settle("symbolInfo", () => {
      this.#requireConnection();
      const symbol = this.#symbols.get(path);
      if (symbol === undefined) {
        return undefined;
      }

      return { typeName: symbol.typeName, byteSize: symbol.bytes.length };
    });
  }

  typeLayout(typeName: string): Promise<TypeLayout | undefined> {
    return this.#settle("typeLayout", () => {
      this.#requireConnection();
      return this.#layouts.get(typeName);
    });
  }

  onPlcState(listener: PlcStateListener): RemoveListener {
    this.#plcStateListeners.add(listener);
    return () => {
      this.#plcStateListeners.delete(listener);
    };
  }

  onConnectionLost(listener: ConnectionLostListener): RemoveListener {
    this.#lostListeners.add(listener);
    return () => {
      this.#lostListeners.delete(listener);
    };
  }

  /** Adds or replaces the symbol at `path` without notifying subscribers; throws on a malformed path. */
  define(path: string, symbol: FakeRawSymbol): void {
    parsePath(path);
    this.#symbols.set(path, { typeName: symbol.typeName, bytes: symbol.bytes.slice() });
  }

  /** Removes the symbol at `path`, as a download that deletes it would. */
  remove(path: string): void {
    this.#symbols.delete(path);
  }

  /** Sets the layout `typeLayout` reports for `typeName`, or removes it when `layout` is undefined. */
  defineLayout(typeName: string, layout: TypeLayout | undefined): void {
    if (layout === undefined) {
      this.#layouts.delete(typeName);
      return;
    }

    this.#layouts.set(typeName, layout);
  }

  /** The stored bytes at `path`, read without a connection. */
  bytesAt(path: string): Uint8Array {
    return this.#symbolAt(path).bytes.slice();
  }

  /** Changes the bytes at `path` on the PLC side and notifies its subscribers. */
  setBytes(path: string, bytes: Uint8Array): void {
    const symbol = this.#symbolAt(path);
    this.#symbols.set(path, { typeName: symbol.typeName, bytes: bytes.slice() });
    for (const subscription of this.#subscriptions.values()) {
      if (subscription.path === path) {
        subscription.onData(bytes.slice());
      }
    }
  }

  /** Sends each notification on `path` one empty frame, its last, as a reference that loses its target does. */
  loseTarget(path: string): void {
    for (const subscription of this.#subscriptions.values()) {
      if (subscription.path === path) {
        subscription.onData(new Uint8Array(0));
      }
    }
  }

  /** Sets the symbol version the next `connect` reports, as a download would. */
  setSymbolVersion(version: number): void {
    this.#symbolVersion = version;
  }

  /** Moves the PLC to `state`; a move to offline also drops the connection, as `dropConnection` does. */
  setPlcState(state: PlcState): void {
    if (state === this.#state) {
      return;
    }

    if (state === PlcState.offline) {
      this.dropConnection();
      this.#state = state;
      return;
    }

    const change = new PlcStateChange(this.#state, state);
    this.#state = state;
    if (this.#connected) {
      this.#emitPlcState(change);
    }
  }

  /** Drops the connection while the PLC keeps its state, ending every notification and reporting the loss. */
  dropConnection(): void {
    if (!this.#connected) {
      return;
    }

    this.#connected = false;
    this.#subscriptions.clear();
    this.#emitPlcState(new PlcStateChange(this.#state, PlcState.offline));
    for (const listener of [...this.#lostListeners]) {
      listener();
    }
  }

  /** Makes the next call of `operation` reject with `error`. */
  rejectNext(operation: FakeRawOperation, error: Error): void {
    this.#rejections.set(operation, error);
  }

  /** The notifications open on `path`, or on every path when it is omitted. */
  activeSubscriptions(path?: string): FakeRawSubscription[] {
    const open = [...this.#subscriptions.values()];
    const matching = open.filter((subscription) => path === undefined || subscription.path === path);
    return matching.map(({ id, path: watched, byteSize, cycleTimeMs }) => ({ id, path: watched, byteSize, cycleTimeMs }));
  }

  #settle<T>(operation: FakeRawOperation, run: () => T): Promise<T> {
    const rejection = this.#rejections.get(operation);
    if (rejection !== undefined) {
      this.#rejections.delete(operation);
      return Promise.reject(rejection);
    }

    return new Promise((resolve) => {
      resolve(run());
    });
  }

  #emitPlcState(change: PlcStateChange): void {
    for (const listener of [...this.#plcStateListeners]) {
      listener(change);
    }
  }

  #deliverCurrent(id: number): void {
    const subscription = this.#subscriptions.get(id);
    const symbol = subscription && this.#symbols.get(subscription.path);
    if (subscription === undefined || symbol === undefined) {
      return;
    }

    subscription.onData(symbol.bytes.slice());
  }

  #requireConnection(): void {
    if (!this.#connected) {
      throw new Error("Not connected.");
    }
  }

  /** The connected symbol at `path`, which must be exactly `byteSize` bytes. */
  #sized(path: string, byteSize: number): FakeRawSymbol {
    this.#requireConnection();
    const symbol = this.#symbolAt(path);
    if (symbol.bytes.length !== byteSize) {
      throw new RangeError(`"${path}" holds ${String(symbol.bytes.length)} bytes, not ${String(byteSize)}.`);
    }

    return symbol;
  }

  #symbolAt(path: string): FakeRawSymbol {
    const symbol = this.#symbols.get(path);
    if (symbol === undefined) {
      throw new Error(`No symbol at "${path}".`);
    }

    return symbol;
  }
}
