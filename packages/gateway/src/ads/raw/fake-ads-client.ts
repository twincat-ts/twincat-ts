import { EventEmitter } from "node:events";

import type { AdsClientEvents, AdsState, AdsSymbol } from "@twincat-ts/ads-client";

import type { AdsClientSession, AdsNotification, RawNotificationSettings } from "./ads-client-adapter.ts";
import type { DataTypeDeclaration } from "./live-type-layout.ts";

/** A symbol the fake client reports, at the address ads-client's symbol info gives it. */
export type FakeClientSymbol = Pick<AdsSymbol, "type" | "size" | "indexGroup" | "indexOffset">;

/** One raw notification the fake client holds open. */
export interface FakeClientNotification {
  readonly notificationHandle: number;
  readonly settings: RawNotificationSettings;
}

/** A `FakeAdsClient` method whose next call `failures` can fail. */
export type FakeClientMethod = "connect" | "unsubscribe" | "deleteVariableHandle" | "getSymbol" | "readPlcSymbolVersion";

/** An error as ads-client raises it for an ADS error code. */
export class FakeAdsError extends Error {
  readonly adsError: { readonly errorCode: number };

  constructor(errorCode: number) {
    super(`ADS error ${String(errorCode)}.`);
    this.adsError = { errorCode };
  }
}

/** ads-client's `Run` state. */
const RUN = 5;

/** An in-memory `AdsClientSession` that records each call, so tests check the commands the adapter sends. */
export class FakeAdsClient
  extends EventEmitter<Pick<AdsClientEvents, "plcRuntimeStateChange" | "connectionLost">>
  implements AdsClientSession
{
  readonly symbols = new Map<string, FakeClientSymbol>();
  /** Bytes by `indexGroup:indexOffset`. */
  readonly memory = new Map<string, Buffer>();
  /** The data-type upload, keyed by lowercase type name. */
  readonly declarations: Record<string, DataTypeDeclaration> = {};
  /** Notifications open, by notification handle. */
  readonly notifications = new Map<number, FakeClientNotification>();
  /** Each variable handle created, as its path and handle, oldest first. */
  readonly createdHandles: [string, number][] = [];
  readonly deletedHandles: number[] = [];
  /** Notification handles released, oldest first. */
  readonly unsubscribed: number[] = [];
  /** `buildFullTypes` of each `getDataTypes` call. */
  readonly dataTypeReads: boolean[] = [];
  /** Methods whose next call rejects with the given error. */
  readonly failures = new Map<FakeClientMethod, Error>();
  symbolVersion = 1;
  /** ads-client's runtime state number, such as 5 for Run and 6 for Stop. */
  adsState = RUN;
  connects = 0;
  disconnects = 0;
  /** True from a connect to the next disconnect, even when the connect failed, as in ads-client while the PLC has no program. */
  #assigned = false;
  #nextHandle = 0x1000;
  #nextNotification = 1;

  connect(): Promise<void> {
    this.connects += 1;
    if (this.#assigned) {
      return Promise.reject(new Error("Connection is already opened. Close the connection first by calling disconnect()"));
    }

    this.#assigned = true;
    return this.#settle("connect", () => undefined);
  }

  disconnect(): Promise<void> {
    this.disconnects += 1;
    this.#assigned = false;
    this.notifications.clear();
    return Promise.resolve();
  }

  readPlcSymbolVersion(): Promise<number> {
    return this.#settle("readPlcSymbolVersion", () => this.symbolVersion);
  }

  readPlcRuntimeState(): Promise<Pick<AdsState, "adsState">> {
    return Promise.resolve({ adsState: this.adsState });
  }

  getSymbol(path: string): Promise<FakeClientSymbol> {
    return this.#settle("getSymbol", () => {
      const symbol = this.symbols.get(path);
      if (symbol === undefined) {
        throw new FakeAdsError(1808);
      }

      return symbol;
    });
  }

  createVariableHandle(path: string): Promise<{ readonly handle: number }> {
    const handle = this.#nextHandle;
    this.#nextHandle += 1;
    this.createdHandles.push([path, handle]);
    return Promise.resolve({ handle });
  }

  deleteVariableHandle(handle: number): Promise<void> {
    return this.#settle("deleteVariableHandle", () => {
      this.deletedHandles.push(handle);
    });
  }

  readRaw(indexGroup: number, indexOffset: number, size: number): Promise<Buffer> {
    const stored = this.memory.get(addressKey(indexGroup, indexOffset)) ?? Buffer.alloc(0);
    return Promise.resolve(Buffer.from(stored.subarray(0, size)));
  }

  writeRaw(indexGroup: number, indexOffset: number, value: Buffer): Promise<void> {
    this.memory.set(addressKey(indexGroup, indexOffset), Buffer.from(value));
    return Promise.resolve();
  }

  subscribe(settings: RawNotificationSettings): Promise<AdsNotification> {
    const notificationHandle = this.#nextNotification;
    this.#nextNotification += 1;
    this.notifications.set(notificationHandle, { notificationHandle, settings });
    return Promise.resolve({ notificationHandle });
  }

  unsubscribe(subscription: AdsNotification): Promise<void> {
    return this.#settle("unsubscribe", () => {
      this.unsubscribed.push(subscription.notificationHandle);
      this.notifications.delete(subscription.notificationHandle);
    });
  }

  getDataTypes(buildFullTypes: boolean): Promise<Readonly<Record<string, DataTypeDeclaration>>> {
    this.dataTypeReads.push(buildFullTypes);
    return Promise.resolve({ ...this.declarations });
  }

  /** Delivers `bytes` on every open notification, as the PLC would on a change. */
  notifyAll(bytes: Buffer): void {
    for (const { settings } of [...this.notifications.values()]) {
      settings.callback({ timestamp: new Date(0), value: bytes });
    }
  }

  /** Reports a runtime-state change to `adsState`, as ads-client's state poller does. */
  changeRuntimeState(adsState: number): void {
    this.adsState = adsState;
    this.emit("plcRuntimeStateChange", { adsState, deviceState: 0 });
  }

  /** Reports a lost connection; ads-client with `autoReconnect: false` then drops its notifications. */
  loseConnection(): void {
    this.notifications.clear();
    this.#assigned = false;
    this.emit("connectionLost", true);
  }

  #settle<T>(method: FakeClientMethod, run: () => T): Promise<T> {
    const failure = this.failures.get(method);
    if (failure !== undefined) {
      this.failures.delete(method);
      return Promise.reject(failure);
    }

    return new Promise((resolve) => {
      resolve(run());
    });
  }
}

function addressKey(indexGroup: number, indexOffset: number): string {
  return `${String(indexGroup)}:${String(indexOffset)}`;
}
