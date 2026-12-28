import { parsePath } from "@twincat-ts/protocol";

import { onlineChangeCountPath } from "./ads-port.ts";
import type {
  AdsConnection,
  AdsPort,
  DriftCheck,
  LostListener,
  OnlineChangeListener,
  PathTypeInfo,
  RemoveListener,
  SubscriptionHandle,
  ValueListener,
} from "./ads-port.ts";
import { DriftError } from "./drift-error.ts";
import { PlcState, PlcStateChange, type PlcStateListener } from "./plc-state.ts";
import { LostTargetError } from "./raw/ads-error.ts";

/** A symbol the fake PLC holds. */
export interface FakeSymbol extends PathTypeInfo {
  /** Current value in the Value Shape. */
  readonly value: unknown;
}

/** An `AdsPort` operation whose next call `rejectNext` can fail. */
export type FakeOperation = "connect" | "read" | "write" | "subscribe" | "checkPaths" | "watchOnlineChanges";

/** A notification the fake holds open. */
export interface FakeSubscription extends SubscriptionHandle {
  /** Cycle time the subscriber asked for. */
  readonly cycleTimeMs: number;
}

/** A write the fake accepted. */
export interface FakeWrite {
  /** Symbol path written. */
  readonly path: string;
  /** Value written, in the Value Shape. */
  readonly value: unknown;
}

/** Starting state of a `FakeAds`. */
export interface FakeAdsOptions {
  /** Symbol version `connect` reports; 1 when omitted. */
  readonly symbolVersion?: number;
  /** PLC state at construction; `run` when omitted. */
  readonly plcState?: PlcState;
}

interface OpenSubscription extends FakeSubscription {
  readonly onValue: ValueListener;
  readonly onLost: LostListener;
}

/**
 * An in-memory `AdsPort` that tests script with symbols, values, PLC-state changes, online changes and type drift.
 * Each path is an independent symbol, so writing `MAIN.st.x` leaves the value at `MAIN.st` unchanged.
 * A path's generated type is the one its first `define` gave it; it matches while its symbol keeps that type unchanged.
 */
export class FakeAds implements AdsPort {
  /** Writes the fake accepted, oldest first. */
  readonly writes: FakeWrite[] = [];

  private readonly symbols = new Map<string, FakeSymbol>();
  private readonly generated = new Map<string, PathTypeInfo>();
  private readonly changedTypes = new Set<string>();
  private readonly verdicts = new Map<string, boolean>();
  private readonly subscriptions = new Map<number, OpenSubscription>();
  private readonly onlineChangeWatches = new Map<number, OnlineChangeListener>();
  private readonly rejections = new Map<FakeOperation, Error>();
  private readonly plcStateListeners = new Set<PlcStateListener>();
  private nextSubscriptionId = 1;
  private onlineChangeCount = 0;
  private isConnected = false;
  private state: PlcState;
  private version: number;

  constructor(options: FakeAdsOptions = {}) {
    this.state = options.plcState ?? PlcState.run;
    this.version = options.symbolVersion ?? 1;
  }

  /** True between a successful `connect` and the next `disconnect` or drop to offline. */
  get connected(): boolean {
    return this.isConnected;
  }

  get plcState(): PlcState {
    return this.state;
  }

  get symbolVersion(): number {
    return this.version;
  }

  /** Number of open notifications on the online-change count. */
  get onlineChangeWatchCount(): number {
    return this.onlineChangeWatches.size;
  }

  connect(): Promise<AdsConnection> {
    return this.settle("connect", () => {
      if (this.state === PlcState.offline) {
        throw new Error("The target is offline.");
      }

      this.isConnected = true;
      this.verdicts.clear();
      return { symbolVersion: this.version, plcState: this.state };
    });
  }

  disconnect(): Promise<void> {
    this.isConnected = false;
    this.closeNotifications();
    return Promise.resolve();
  }

  read(path: string): Promise<unknown> {
    return this.settle("read", () => structuredClone(this.matchingSymbol(path).value));
  }

  write(path: string, value: unknown): Promise<void> {
    return this.settle("write", () => {
      this.matchingSymbol(path);
      this.setValue(path, value);
      this.writes.push({ path, value: structuredClone(value) });
    });
  }

  subscribe(
    path: string,
    cycleTimeMs: number,
    onValue: ValueListener,
    onLost: LostListener = () => undefined,
  ): Promise<SubscriptionHandle> {
    return this.settle("subscribe", () => {
      this.matchingSymbol(path);
      const id = this.takeId();
      this.subscriptions.set(id, { id, path, cycleTimeMs, onValue, onLost });
      queueMicrotask(() => {
        this.deliverCurrent(id);
      });
      return { id, path };
    });
  }

  unsubscribe(handle: SubscriptionHandle): Promise<void> {
    this.subscriptions.delete(handle.id);
    this.onlineChangeWatches.delete(handle.id);
    return Promise.resolve();
  }

  /** Does nothing, because the fake's paths are independent symbols with no members. */
  retryUnsetMembers(): Promise<void> {
    return Promise.resolve();
  }

  checkPaths(paths: readonly string[]): Promise<DriftCheck> {
    return this.settle("checkPaths", () => {
      this.requireConnection();
      const matched = paths.filter((path) => this.matches(path));
      const mismatched = paths.filter((path) => !matched.includes(path));
      for (const path of paths) {
        this.verdicts.set(path, matched.includes(path));
      }

      for (const [id, subscription] of this.subscriptions) {
        if (mismatched.includes(subscription.path)) {
          this.subscriptions.delete(id);
        }
      }

      return { matched, mismatched };
    });
  }

  watchOnlineChanges(listener: OnlineChangeListener): Promise<SubscriptionHandle> {
    return this.settle("watchOnlineChanges", () => {
      this.requireConnection();
      const id = this.takeId();
      this.onlineChangeWatches.set(id, listener);
      return { id, path: onlineChangeCountPath };
    });
  }

  onPlcState(listener: PlcStateListener): RemoveListener {
    this.plcStateListeners.add(listener);
    return () => {
      this.plcStateListeners.delete(listener);
    };
  }

  /** Adds or replaces the symbol at `path` without notifying subscribers; the first define sets its generated type. */
  define(path: string, symbol: FakeSymbol): void {
    parsePath(path);
    this.symbols.set(path, { ...symbol, value: structuredClone(symbol.value) });
    if (!this.generated.has(path)) {
      this.generated.set(path, { typeName: symbol.typeName, byteSize: symbol.byteSize });
    }
  }

  /** Removes the symbol at `path`, as a download that deletes it would. */
  remove(path: string): void {
    this.symbols.delete(path);
  }

  /** The stored value at `path`, read without a connection. */
  valueAt(path: string): unknown {
    return structuredClone(this.symbolAt(path).value);
  }

  /** Changes the value at `path` on the PLC side and notifies its subscribers. */
  setValue(path: string, value: unknown): void {
    const symbol = this.symbolAt(path);
    this.symbols.set(path, { ...symbol, value: structuredClone(value) });
    for (const subscription of this.subscriptions.values()) {
      if (subscription.path === path) {
        subscription.onValue(structuredClone(value));
      }
    }
  }

  /** Moves the PLC to `state`; a drop to offline also closes the connection and every notification. */
  setPlcState(state: PlcState): void {
    if (state === this.state) {
      return;
    }

    const change = new PlcStateChange(this.state, state);
    this.state = state;
    if (!this.isConnected) {
      return;
    }

    if (state === PlcState.offline) {
      this.isConnected = false;
      this.closeNotifications();
    }

    for (const listener of [...this.plcStateListeners]) {
      listener(change);
    }
  }

  /** Sets the symbol version the next `connect` reports, as an activation would. */
  setSymbolVersion(version: number): void {
    this.version = version;
  }

  /** Makes the live layout of `typeName` differ from the generated one, as an online change that edits it would. */
  changeType(typeName: string): void {
    this.changedTypes.add(typeName);
  }

  /** Makes the live layout of `typeName` equal the generated one again. */
  restoreType(typeName: string): void {
    this.changedTypes.delete(typeName);
  }

  /** Increments the online-change count; while connected it forgets every verdict and calls each online-change watch. */
  onlineChange(): void {
    this.onlineChangeCount += 1;
    if (!this.isConnected) {
      return;
    }

    this.verdicts.clear();
    for (const listener of [...this.onlineChangeWatches.values()]) {
      listener(this.onlineChangeCount);
    }
  }

  /** Ends every notification on `path` and tells its subscribers, as a reference that loses its target does. */
  loseTarget(path: string): void {
    for (const [id, subscription] of this.subscriptions) {
      if (subscription.path === path) {
        this.subscriptions.delete(id);
        subscription.onLost(new LostTargetError(path));
      }
    }
  }

  /** Closes every value notification without telling the subscribers, as a runtime restart does. */
  dropSubscriptions(): void {
    this.subscriptions.clear();
  }

  /** Makes the next call of `operation` reject with `error`. */
  rejectNext(operation: FakeOperation, error: Error): void {
    this.rejections.set(operation, error);
  }

  /** The value notifications open on `path`, or on every path when it is omitted. */
  activeSubscriptions(path?: string): FakeSubscription[] {
    const open = [...this.subscriptions.values()];
    const matching = open.filter((subscription) => path === undefined || subscription.path === path);
    return matching.map(({ id, path: watched, cycleTimeMs }) => ({ id, path: watched, cycleTimeMs }));
  }

  private settle<T>(operation: FakeOperation, run: () => T): Promise<T> {
    const rejection = this.rejections.get(operation);
    if (rejection !== undefined) {
      this.rejections.delete(operation);
      return Promise.reject(rejection);
    }

    return new Promise((resolve) => {
      resolve(run());
    });
  }

  private takeId(): number {
    const id = this.nextSubscriptionId;
    this.nextSubscriptionId += 1;
    return id;
  }

  private deliverCurrent(id: number): void {
    const subscription = this.subscriptions.get(id);
    const symbol = subscription && this.symbols.get(subscription.path);
    if (subscription === undefined || symbol === undefined) {
      return;
    }

    subscription.onValue(structuredClone(symbol.value));
  }

  private requireConnection(): void {
    if (!this.isConnected) {
      throw new Error("Not connected.");
    }
  }

  /** The symbol at `path` while connected; throws a `DriftError` when the path does not match its generated type. */
  private matchingSymbol(path: string): FakeSymbol {
    this.requireConnection();
    const symbol = this.symbolAt(path);
    const matches = this.verdicts.get(path) ?? this.matches(path);
    this.verdicts.set(path, matches);
    if (!matches) {
      throw new DriftError(path);
    }

    return symbol;
  }

  private matches(path: string): boolean {
    const symbol = this.symbols.get(path);
    const generated = this.generated.get(path);
    if (symbol === undefined || generated === undefined || this.changedTypes.has(symbol.typeName)) {
      return false;
    }

    return symbol.typeName === generated.typeName && symbol.byteSize === generated.byteSize;
  }

  private closeNotifications(): void {
    this.subscriptions.clear();
    this.onlineChangeWatches.clear();
  }

  private symbolAt(path: string): FakeSymbol {
    const symbol = this.symbols.get(path);
    if (symbol === undefined) {
      throw new Error(`No symbol at "${path}".`);
    }

    return symbol;
  }
}
