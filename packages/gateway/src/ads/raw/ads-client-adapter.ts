import type { TypeLayout } from "@twincat-ts/protocol";
import {
  ADS,
  type ActiveSubscription,
  type AdsState,
  type AdsSymbol,
  type SubscriptionData,
  type SubscriptionSettings,
} from "@twincat-ts/ads-client";

import type { AdsConnection, RemoveListener } from "../ads-port.ts";
import { PlcState, PlcStateChange, type PlcStateListener } from "../plc-state.ts";
import { AdsErrorCode, adsErrorCode } from "./ads-error.ts";
import {
  type DataTypeDeclaration,
  type DataTypeSource,
  joinNamespace,
  LiveTypeLayouts,
} from "./live-type-layout.ts";
import type {
  ConnectionLostListener,
  RawAds,
  RawDataListener,
  RawSubscription,
  RawSymbolInfo,
} from "./raw-ads.ts";
import { RequestLimiter } from "./request-limiter.ts";

/** An open ads-client notification, as far as the adapter keeps it. */
export type AdsNotification = Pick<ActiveSubscription<Buffer>, "notificationHandle">;

/** A raw ads-client subscription request whose callback takes only the notification's data. */
export interface RawNotificationSettings extends Omit<SubscriptionSettings<Buffer>, "callback"> {
  callback: (data: SubscriptionData<Buffer>) => void;
}

/** The part of an ads-client `Client` the adapter uses; the client is created with `autoReconnect: false`. */
export interface AdsClientSession extends DataTypeSource {
  connect(): Promise<unknown>;
  disconnect(): Promise<void>;
  readPlcSymbolVersion(): Promise<number>;
  readPlcRuntimeState(): Promise<Pick<AdsState, "adsState">>;
  getSymbol(path: string): Promise<Pick<AdsSymbol, "type" | "size" | "indexGroup" | "indexOffset">>;
  createVariableHandle(path: string): Promise<{ readonly handle: number }>;
  deleteVariableHandle(handle: number): Promise<void>;
  readRaw(indexGroup: number, indexOffset: number, size: number): Promise<Buffer>;
  writeRaw(indexGroup: number, indexOffset: number, value: Buffer): Promise<void>;
  subscribe(settings: RawNotificationSettings): Promise<AdsNotification>;
  unsubscribe(subscription: AdsNotification): Promise<void>;
  on(event: "plcRuntimeStateChange", listener: (state: AdsState) => void): unknown;
  on(event: "connectionLost", listener: () => void): unknown;
}

/** Most ADS requests the adapter keeps in flight, because TwinCAT over MQTT silently drops requests beyond about 192 in flight. */
export const maxAdsRequestsInFlight = 64;

/** Options of one `AdsClientAdapter`. */
export interface AdsClientAdapterOptions {
  /** Most ADS requests in flight at once; `maxAdsRequestsInFlight` when left out. */
  readonly maxRequestsInFlight?: number;
}

const handleIndexGroup = ADS.ADS_RESERVED_INDEX_GROUPS.SymbolValueByHandle;

/** An `AdsClientSession` without its events, which notifications and state changes arrive through. */
type AdsClientRequests = Omit<AdsClientSession, "on">;

/**
 * An `AdsClientSession`'s calls with its ADS requests sharing one `RequestLimiter`.
 * Connecting and disconnecting pass straight through, so a disconnect never waits behind queued requests.
 */
class LimitedSession implements AdsClientRequests {
  readonly #client: AdsClientRequests;
  readonly #limiter: RequestLimiter;

  constructor(client: AdsClientRequests, limiter: RequestLimiter) {
    this.#client = client;
    this.#limiter = limiter;
  }

  connect(): Promise<unknown> {
    return this.#client.connect();
  }

  disconnect(): Promise<void> {
    return this.#client.disconnect();
  }

  readPlcSymbolVersion(): Promise<number> {
    return this.#limiter.run(() => this.#client.readPlcSymbolVersion());
  }

  readPlcRuntimeState(): Promise<Pick<AdsState, "adsState">> {
    return this.#limiter.run(() => this.#client.readPlcRuntimeState());
  }

  getSymbol(path: string): Promise<Pick<AdsSymbol, "type" | "size" | "indexGroup" | "indexOffset">> {
    return this.#limiter.run(() => this.#client.getSymbol(path));
  }

  createVariableHandle(path: string): Promise<{ readonly handle: number }> {
    return this.#limiter.run(() => this.#client.createVariableHandle(path));
  }

  deleteVariableHandle(handle: number): Promise<void> {
    return this.#limiter.run(() => this.#client.deleteVariableHandle(handle));
  }

  readRaw(indexGroup: number, indexOffset: number, size: number): Promise<Buffer> {
    return this.#limiter.run(() => this.#client.readRaw(indexGroup, indexOffset, size));
  }

  writeRaw(indexGroup: number, indexOffset: number, value: Buffer): Promise<void> {
    return this.#limiter.run(() => this.#client.writeRaw(indexGroup, indexOffset, value));
  }

  subscribe(settings: RawNotificationSettings): Promise<AdsNotification> {
    return this.#limiter.run(() => this.#client.subscribe(settings));
  }

  unsubscribe(subscription: AdsNotification): Promise<void> {
    return this.#limiter.run(() => this.#client.unsubscribe(subscription));
  }

  getDataTypes(buildFullTypes: boolean): Promise<Readonly<Record<string, DataTypeDeclaration>>> {
    return this.#limiter.run(() => this.#client.getDataTypes(buildFullTypes));
  }
}

/** Where one path's bytes live: a variable handle, or a `BIT`'s bit-addressed group and offset. */
interface PathAddress {
  readonly indexGroup: number;
  readonly indexOffset: number;
  /** The variable handle to release on disconnect; undefined for a `BIT` address. */
  readonly handle: number | undefined;
}

/** The handles and notifications of one connection, all dropped together when it ends. */
class ConnectionScope {
  /** False before `connect` completes and after the connection ends. */
  open = false;
  readonly addresses = new Map<string, Promise<PathAddress>>();
  readonly notifications = new Map<number, AdsNotification>();
}

/**
 * `RawAds` over ads-client, which carries the connection, variable handles, raw bytes and type info and decodes no values.
 * Reconnects belong to the caller: each `connect` starts with no handles or notifications from before.
 */
export class AdsClientAdapter implements RawAds {
  readonly #client: AdsClientRequests;
  readonly #limiter: RequestLimiter;
  readonly #plcStateListeners = new Set<PlcStateListener>();
  readonly #lostListeners = new Set<ConnectionLostListener>();
  #scope = new ConnectionScope();
  #plcState: PlcState = PlcState.offline;
  #nextSubscriptionId = 1;

  constructor(client: AdsClientSession, options: AdsClientAdapterOptions = {}) {
    this.#limiter = new RequestLimiter(options.maxRequestsInFlight ?? maxAdsRequestsInFlight);
    this.#client = new LimitedSession(client, this.#limiter);
    client.on("plcRuntimeStateChange", (state) => {
      this.#changePlcState(plcStateOf(state));
    });
    client.on("connectionLost", () => {
      this.#lose();
    });
  }

  async connect(): Promise<AdsConnection> {
    const scope = new ConnectionScope();
    this.#scope = scope;
    // A request queued on the previous connection would otherwise reach this one and leak its handle or notification.
    await this.#limiter.idle();
    try {
      await this.#client.connect();
      const symbolVersion = await this.#client.readPlcSymbolVersion();
      const runtimeState = await this.#client.readPlcRuntimeState();
      this.#plcState = plcStateOf(runtimeState);
      scope.open = true;
      return { symbolVersion, plcState: this.#plcState };
    } catch (error) {
      // ads-client keeps its socket when the PLC has no program, and refuses every later connect until a disconnect.
      await this.#client.disconnect().catch(() => undefined);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    const scope = this.#scope;
    this.#scope = new ConnectionScope();
    this.#plcState = PlcState.offline;
    if (!scope.open) {
      return;
    }

    scope.open = false;
    try {
      // A notification is registered on its handle's index offset, so it goes before the handle does.
      const notifications = [...scope.notifications.values()];
      scope.notifications.clear();
      for (const notification of notifications) {
        await this.#client.unsubscribe(notification).catch(ignoreCode(AdsErrorCode.notificationHandleInvalid));
      }

      await this.#releaseHandles(scope);
    } finally {
      await this.#client.disconnect();
    }
  }

  async read(path: string, byteSize: number): Promise<Uint8Array> {
    const { indexGroup, indexOffset } = await this.#address(path);
    const data = await this.#client.readRaw(indexGroup, indexOffset, byteSize);
    return bytesOf(data);
  }

  async write(path: string, data: Uint8Array): Promise<void> {
    const { indexGroup, indexOffset } = await this.#address(path);
    const value = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    await this.#client.writeRaw(indexGroup, indexOffset, value);
  }

  async subscribe(path: string, byteSize: number, cycleTimeMs: number, onData: RawDataListener): Promise<RawSubscription> {
    const scope = this.#scope;
    const { indexGroup, indexOffset } = await this.#address(path);
    const notification = await this.#client.subscribe({
      target: { indexGroup, indexOffset, size: byteSize },
      callback: (data) => {
        if (scope.open) {
          onData(bytesOf(data.value));
        }
      },
      cycleTime: cycleTimeMs,
      sendOnChange: true,
    });

    const id = this.#nextSubscriptionId;
    this.#nextSubscriptionId += 1;
    scope.notifications.set(id, notification);
    return { id, path };
  }

  async unsubscribe(subscription: RawSubscription): Promise<void> {
    const notifications = this.#scope.notifications;
    const notification = notifications.get(subscription.id);
    if (notification === undefined) {
      return;
    }

    notifications.delete(subscription.id);
    await this.#client.unsubscribe(notification).catch(ignoreCode(AdsErrorCode.notificationHandleInvalid));
  }

  async symbolInfo(path: string): Promise<RawSymbolInfo | undefined> {
    const symbol = await this.#client.getSymbol(path).catch(ignoreCode(AdsErrorCode.symbolNotFound));
    if (symbol === undefined) {
      return undefined;
    }

    return { typeName: joinNamespace(symbol.type), byteSize: symbol.size };
  }

  async typeLayout(typeName: string): Promise<TypeLayout | undefined> {
    const layouts = await LiveTypeLayouts.read(this.#client);
    return layouts.get(typeName);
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

  /** The address of `path` in this connection, resolved once and shared by every read, write and subscription. */
  #address(path: string): Promise<PathAddress> {
    const addresses = this.#scope.addresses;
    const known = addresses.get(path);
    if (known !== undefined) {
      return known;
    }

    const resolving = this.#resolve(path);
    addresses.set(path, resolving);
    resolving.catch(() => {
      if (addresses.get(path) === resolving) {
        addresses.delete(path);
      }
    });
    return resolving;
  }

  async #resolve(path: string): Promise<PathAddress> {
    const symbol = await this.#client.getSymbol(path);
    if (symbol.type === "BIT") {
      return { indexGroup: symbol.indexGroup, indexOffset: symbol.indexOffset, handle: undefined };
    }

    const { handle } = await this.#client.createVariableHandle(path);
    return { indexGroup: handleIndexGroup, indexOffset: handle, handle };
  }

  async #releaseHandles(scope: ConnectionScope): Promise<void> {
    const settled = await Promise.allSettled(scope.addresses.values());
    for (const result of settled) {
      const handle = result.status === "fulfilled" ? result.value.handle : undefined;
      if (handle !== undefined) {
        await this.#client.deleteVariableHandle(handle).catch(ignoreCode(AdsErrorCode.notificationHandleInvalid));
      }
    }
  }

  #changePlcState(state: PlcState): void {
    if (!this.#scope.open || state === this.#plcState) {
      return;
    }

    const change = new PlcStateChange(this.#plcState, state);
    this.#plcState = state;
    for (const listener of [...this.#plcStateListeners]) {
      listener(change);
    }
  }

  #lose(): void {
    if (!this.#scope.open) {
      return;
    }

    this.#changePlcState(PlcState.offline);
    this.#scope.open = false;
    this.#scope = new ConnectionScope();
    for (const listener of [...this.#lostListeners]) {
      listener();
    }
  }
}

/** A plain `Uint8Array` view of `buffer`'s bytes, without copying. */
function bytesOf(buffer: Buffer): Uint8Array {
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

function plcStateOf({ adsState }: Pick<AdsState, "adsState">): PlcState {
  return adsState === ADS.ADS_STATE.Run ? PlcState.run : PlcState.stop;
}

/** A rejection handler that resolves to undefined for ADS error `code` and rethrows anything else. */
function ignoreCode(code: number): (error: unknown) => undefined {
  return (error) => {
    if (adsErrorCode(error) !== code) {
      throw error;
    }

    return undefined;
  };
}
