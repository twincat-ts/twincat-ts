import type { PlcValue, ValueCodec } from "../codec/value-codec.ts";
import type { LostListener, ValueListener } from "./ads-port.ts";
import { LostTargetError } from "./raw/ads-error.ts";
import type { RawAds, RawSubscription } from "./raw/raw-ads.ts";
import { isUnsetReference, type ReferenceMembers } from "./reference-members.ts";

/** What a `MergedSubscription` watches and whom it tells. */
export interface MergedSubscriptionOptions {
  /** Symbol path to watch. */
  readonly path: string;
  /** [B] Size of the value at `path`. */
  readonly byteSize: number;
  /** Cycle time at which the PLC checks the value and each reference member for a change. */
  readonly cycleTimeMs: number;
  readonly codec: ValueCodec;
  /** The `REFERENCE TO` members inside the value. */
  readonly references: ReferenceMembers;
  /** Receives each merged value. */
  readonly onValue: ValueListener;
  /** Told when `path` itself is a reference, or lies behind one, that lost its target. */
  readonly onLost: LostListener;
}

/** The notification on one `REFERENCE TO` member; an unset reference has none, so it is opened again until it has a target. */
export class MemberNotification {
  /** Symbol path of the member. */
  readonly path: string;

  readonly #references: ReferenceMembers;
  readonly #cycleTimeMs: number;
  readonly #onValue: (value: PlcValue) => void;
  #subscription: RawSubscription | undefined;
  #unset = false;
  #released = false;

  constructor(path: string, references: ReferenceMembers, cycleTimeMs: number, onValue: (value: PlcValue) => void) {
    this.path = path;
    this.#references = references;
    this.#cycleTimeMs = cycleTimeMs;
    this.#onValue = onValue;
  }

  /** True while the reference has no target, as far as the last open or notification told. */
  get unset(): boolean {
    return this.#unset;
  }

  /** Opens the notification, replacing an ended one; resolves for an unset reference and rejects on any other failure. */
  async open(raw: RawAds): Promise<void> {
    const wasUnset = this.#unset;
    await this.#drop(raw);
    this.#unset = false;
    let subscription: RawSubscription;
    try {
      subscription = await raw.subscribe(
        this.path,
        this.#references.byteSize(this.path),
        this.#cycleTimeMs,
        (data) => {
          this.#receive(data);
        },
      );
    } catch (error) {
      this.#unset = wasUnset || isUnsetReference(error);
      if (!isUnsetReference(error)) {
        throw error;
      }

      if (!wasUnset) {
        this.#onValue(undefined);
      }

      return;
    }

    this.#subscription = subscription;
    if (this.#released) {
      await this.#drop(raw);
    }
  }

  /** Releases the notification for good, one still opening included. */
  async release(raw: RawAds): Promise<void> {
    this.#released = true;
    await this.#drop(raw);
  }

  async #drop(raw: RawAds): Promise<void> {
    const subscription = this.#subscription;
    this.#subscription = undefined;
    if (subscription !== undefined) {
      await raw.unsubscribe(subscription);
    }
  }

  #receive(data: Uint8Array): void {
    if (data.length === 0) {
      this.#unset = true;
      this.#onValue(undefined);
      return;
    }

    this.#onValue(this.#references.decode(this.path, data));
  }
}

/**
 * One `AdsPort` subscription: the path's own notification plus one per `REFERENCE TO` member, merged into one value.
 * Nothing reaches the listener until the path and every member have delivered their first value.
 */
export class MergedSubscription {
  readonly #options: MergedSubscriptionOptions;
  readonly #notifications: readonly MemberNotification[];
  readonly #values = new Map<string, PlcValue>();
  readonly #pending: Set<string>;
  #own: RawSubscription | undefined;
  #value: PlcValue = undefined;
  #received = false;

  constructor(options: MergedSubscriptionOptions) {
    this.#options = options;
    const { references, cycleTimeMs } = options;
    this.#pending = new Set(references.paths);
    this.#notifications = references.paths.map(
      (path) =>
        new MemberNotification(path, references, cycleTimeMs, (value) => {
          this.#settleMember(path, value);
        }),
    );
  }

  /** Symbol path the subscription watches. */
  get path(): string {
    return this.#options.path;
  }

  /** The members whose reference has no target. */
  get unsetMembers(): readonly MemberNotification[] {
    return this.#notifications.filter((member) => member.unset);
  }

  /** Opens the path's notification and one per reference member; on a failure, releases what it opened and rejects. */
  async open(raw: RawAds): Promise<void> {
    const { path, byteSize, cycleTimeMs } = this.#options;
    try {
      this.#own = await raw.subscribe(path, byteSize, cycleTimeMs, (data) => {
        this.#receive(data);
      });

      for (const member of this.#notifications) {
        await member.open(raw);
      }
    } catch (error) {
      await this.release(raw);
      throw error;
    }
  }

  /** Releases every notification this subscription opened. */
  async release(raw: RawAds): Promise<void> {
    const own = this.#own;
    this.#own = undefined;
    const releasing = this.#notifications.map((member) => member.release(raw));
    if (own !== undefined) {
      releasing.push(raw.unsubscribe(own));
    }

    await Promise.all(releasing);
  }

  #receive(data: Uint8Array): void {
    const { path, byteSize, codec, onLost } = this.#options;
    if (data.length === 0 && byteSize > 0) {
      onLost(new LostTargetError(path));
      return;
    }

    this.#value = codec.decode(path, data);
    this.#received = true;
    this.#emit();
  }

  #settleMember(memberPath: string, value: PlcValue): void {
    this.#values.set(memberPath, value);
    this.#pending.delete(memberPath);
    this.#emit();
  }

  #emit(): void {
    if (!this.#received || this.#pending.size > 0) {
      return;
    }

    this.#options.onValue(this.#options.references.merge(this.#value, this.#values));
  }
}
