import type { ProgramLayout } from "@twincat-ts/protocol";

import { LayoutTable } from "../codec/layout-table.ts";
import { ValueCodec } from "../codec/value-codec.ts";
import { onlineChangeCountPath } from "./ads-port.ts";
import type {
  AdsConnection,
  AdsPort,
  DriftCheck,
  LostListener,
  OnlineChangeListener,
  RemoveListener,
  SubscriptionHandle,
  ValueListener,
} from "./ads-port.ts";
import { type MemberNotification, MergedSubscription } from "./merged-subscription.ts";
import { PathDrift } from "./path-drift.ts";
import type { PlcStateListener } from "./plc-state.ts";
import type { RawAds, RawSubscription } from "./raw/raw-ads.ts";
import { ReferenceMembers } from "./reference-members.ts";
import { Rotation } from "./rotation.ts";

/** [B] Size of the `UDINT` online-change count. */
const onlineChangeCountSize = 4;

/** Cycle time of the `OnlineChangeCnt` notification only; every other subscription keeps its configured cycle time. */
const onlineChangeCycleTimeMs = 200;

/** A notification the port holds open under one `SubscriptionHandle`. */
interface OpenNotification {
  /** Symbol path the notification watches. */
  readonly path: string;

  /** Releases every raw notification behind this one. */
  release(raw: RawAds): Promise<void>;
}

/** The notification on the online-change count, calling back on each increment after its first value. */
class OnlineChangeWatch implements OpenNotification {
  readonly path = onlineChangeCountPath;
  readonly #onIncrement: OnlineChangeListener;
  #subscription: RawSubscription | undefined;
  #count: number | undefined;

  constructor(onIncrement: OnlineChangeListener) {
    this.#onIncrement = onIncrement;
  }

  async open(raw: RawAds): Promise<void> {
    this.#subscription = await raw.subscribe(this.path, onlineChangeCountSize, onlineChangeCycleTimeMs, (data) => {
      this.#receive(data);
    });
  }

  async release(raw: RawAds): Promise<void> {
    const subscription = this.#subscription;
    this.#subscription = undefined;
    if (subscription !== undefined) {
      await raw.unsubscribe(subscription);
    }
  }

  #receive(data: Uint8Array): void {
    const count = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0, true);
    const previous = this.#count;
    this.#count = count;
    if (previous === undefined || previous === count) {
      return;
    }

    this.#onIncrement(count);
  }
}

/**
 * The value-shaped `AdsPort` over `RawAds`: every path is sized from the layout table and passes through the codec.
 * A write goes to one variable path without reading first; a struct's `REFERENCE TO` members are read through their own handles.
 * A path is used only while it matches the generated types, checked on first use and kept until the next connect or online change.
 */
export class CodecAdsPort implements AdsPort {
  readonly #raw: RawAds;
  #table: LayoutTable;
  #codec: ValueCodec;
  #drift: PathDrift;
  readonly #references = new Map<string, ReferenceMembers>();
  readonly #notifications = new Map<number, OpenNotification>();
  readonly #unsetTurns = new Rotation<MemberNotification>();
  #nextSubscriptionId = 1;

  constructor(raw: RawAds, layout: ProgramLayout) {
    this.#raw = raw;
    this.#table = new LayoutTable(layout);
    this.#codec = new ValueCodec(this.#table);
    this.#drift = new PathDrift(raw, layout);
    raw.onConnectionLost(() => {
      this.#notifications.clear();
    });
  }

  /** Sizes, checks and codes every later call by `layout`; a notification already open keeps the layout it was opened with. */
  useLayout(layout: ProgramLayout): void {
    this.#table = new LayoutTable(layout);
    this.#codec = new ValueCodec(this.#table);
    this.#drift = new PathDrift(this.#raw, layout);
    this.#references.clear();
  }

  async connect(): Promise<AdsConnection> {
    const connection = await this.#raw.connect();
    this.#drift.reset();
    return connection;
  }

  async disconnect(): Promise<void> {
    this.#notifications.clear();
    await this.#raw.disconnect();
  }

  async read(path: string): Promise<unknown> {
    const { byteSize } = this.#table.resolve(path);
    await this.#drift.require(path);
    const bytes = await this.#raw.read(path, byteSize);
    const value = this.#codec.decode(path, bytes);
    return this.#referencesOf(path).fill(value);
  }

  async write(path: string, value: unknown): Promise<void> {
    const encoded = this.#codec.encode(path, value);
    await this.#drift.require(encoded.path);
    await this.#raw.write(encoded.path, encoded.bytes);
  }

  async subscribe(
    path: string,
    cycleTimeMs: number,
    onValue: ValueListener,
    onLost: LostListener = () => undefined,
  ): Promise<SubscriptionHandle> {
    const { byteSize } = this.#table.resolve(path);
    await this.#drift.require(path);
    const subscription = new MergedSubscription({
      path,
      byteSize,
      cycleTimeMs,
      codec: this.#codec,
      references: this.#referencesOf(path),
      onValue,
      onLost,
    });
    await subscription.open(this.#raw);
    return this.#hold(subscription);
  }

  async retryUnsetMembers(limit: number): Promise<void> {
    const held = [...this.#notifications.values()];
    const unset = held.flatMap((notification) =>
      notification instanceof MergedSubscription ? notification.unsetMembers : [],
    );
    const turn = this.#unsetTurns.take(unset, limit);
    // A member that fails for another reason stays unset, so a later turn opens it.
    await Promise.allSettled(turn.map((member) => member.open(this.#raw)));
  }

  async unsubscribe(handle: SubscriptionHandle): Promise<void> {
    const notification = this.#notifications.get(handle.id);
    if (notification === undefined) {
      return;
    }

    this.#notifications.delete(handle.id);
    await notification.release(this.#raw);
  }

  async checkPaths(paths: readonly string[]): Promise<DriftCheck> {
    const check = await this.#drift.check(paths);
    const releasing: Promise<void>[] = [];
    for (const [id, notification] of this.#notifications) {
      if (check.mismatched.includes(notification.path)) {
        this.#notifications.delete(id);
        releasing.push(notification.release(this.#raw));
      }
    }

    await Promise.all(releasing);
    return check;
  }

  async watchOnlineChanges(listener: OnlineChangeListener): Promise<SubscriptionHandle> {
    const watch = new OnlineChangeWatch((count) => {
      this.#drift.reset();
      listener(count);
    });
    await watch.open(this.#raw);
    return this.#hold(watch);
  }

  onPlcState(listener: PlcStateListener): RemoveListener {
    return this.#raw.onPlcState(listener);
  }

  #hold(notification: OpenNotification): SubscriptionHandle {
    const id = this.#nextSubscriptionId;
    this.#nextSubscriptionId += 1;
    this.#notifications.set(id, notification);
    return { id, path: notification.path };
  }

  /** The reference members inside the value at `path`, found once per path. */
  #referencesOf(path: string): ReferenceMembers {
    const known = this.#references.get(path);
    if (known !== undefined) {
      return known;
    }

    const references = new ReferenceMembers(this.#raw, this.#table, this.#codec, path);
    this.#references.set(path, references);
    return references;
  }
}
