import type { GatewayMessage, ReadableMessage, UnreadableMessage } from "@twincat-ts/protocol";

import type { AdsPort, SubscriptionHandle } from "../ads/ads-port.ts";
import { adsErrorCode } from "../ads/raw/ads-error.ts";

/** A `values` message as the gateway sends it. */
export type ValuesMessage = Extract<GatewayMessage, { op: "values" }>;

/** One path's value stamped with its sequence number, as a `values` message carries it. */
export type ValueUpdate = Readonly<ValuesMessage["updates"][number]>;

/** Receives the updates of the paths it subscribes to, and news of a path that cannot be watched or has recovered. */
export interface ValueSink {
  /** Takes one update, synchronously as the notification fires. */
  push(update: ValueUpdate): void;

  /** Takes the news that a path's notification failed to open or ended, synchronously as it does. */
  unreadable(message: UnreadableMessage): void;

  /** Takes the news that a path's notification opened after a failure it was told of. */
  readable(message: ReadableMessage): void;
}

/** What a client is told when a notification fails to open; the ADS library's own message goes only to the log. */
export const subscribeFailedReason = "subscribe failed";

/** Whether the target can be reached, since a notification that failed to open while it cannot says nothing about the path. */
export interface TargetReach {
  /** True while the gateway holds a connection to the target, as far as it knows. */
  readonly connected: boolean;

  /** Resolves whether the target answers a request now, which catches a drop the connection has not reported yet. */
  answers(): Promise<boolean>;
}

/** A target taken to be in reach, for a subscription that has no connection to watch. */
export const assumedReach: TargetReach = { connected: true, answers: () => Promise.resolve(true) };

/** The `unreadable` message for `path`, whose notification failed to open with `error`. */
function unreadableMessage(path: string, error: unknown): UnreadableMessage {
  const reason = subscribeFailedReason;
  const adsError = adsErrorCode(error);
  return adsError === undefined ? { op: "unreadable", path, reason } : { op: "unreadable", path, reason, adsError };
}

/**
 * One path's ADS notification, shared by every sink subscribed to the path, with its latest value and `seq`.
 * A failed open or an ended notification reaches every sink once, and each later sink, until an open succeeds and tells them it did; an open that failed out of the target's reach only rejects.
 * Registering and releasing run one at a time, in call order.
 */
export class PathSubscription {
  /** Exact symbol path the notification watches. */
  readonly path: string;

  private readonly ads: AdsPort;
  private readonly cycleTimeMs: number;
  private readonly reach: TargetReach;
  private readonly sinks = new Set<ValueSink>();
  private handle: SubscriptionHandle | undefined;
  private latest: ValueUpdate | undefined;
  private failure: UnreadableMessage | undefined;
  private lastSeq: number;
  private generation = 0;
  private released = false;
  private failed = false;
  private queue: Promise<void> = Promise.resolve();

  /**
   * @param ads Target the notification opens on.
   * @param path Exact symbol path to watch.
   * @param cycleTimeMs Cycle time at which the PLC checks the value for a change.
   * @param lastSeq Sequence number the first update follows.
   * @param reach Decides whether a failed open is news about the path.
   */
  constructor(ads: AdsPort, path: string, cycleTimeMs: number, lastSeq = 0, reach = assumedReach) {
    this.ads = ads;
    this.path = path;
    this.cycleTimeMs = cycleTimeMs;
    this.lastSeq = lastSeq;
    this.reach = reach;
  }

  /** Sequence number of the latest update; increases by one with each update. */
  get seq(): number {
    return this.lastSeq;
  }

  /** The latest update, or undefined before the first one arrives. */
  get current(): ValueUpdate | undefined {
    return this.latest;
  }

  /** Number of sinks subscribed. */
  get sinkCount(): number {
    return this.sinks.size;
  }

  /** True while an ADS notification is open. */
  get registered(): boolean {
    return this.handle !== undefined;
  }

  /** True when the path has no working notification because the last open failed or the notification ended. */
  get needsRetry(): boolean {
    return this.failed && !this.released;
  }

  /** True when `sink` is subscribed. */
  has(sink: ValueSink): boolean {
    return this.sinks.has(sink);
  }

  /** Subscribes `sink` and hands it the current value and the standing failure at once, when there are any. */
  add(sink: ValueSink): void {
    if (this.sinks.has(sink)) {
      return;
    }

    this.sinks.add(sink);
    if (this.latest !== undefined) {
      sink.push(this.latest);
    }

    if (this.failure !== undefined) {
      sink.unreadable(this.failure);
    }
  }

  /** Unsubscribes `sink`; the notification stays open until `release`. */
  remove(sink: ValueSink): void {
    this.sinks.delete(sink);
  }

  /** Opens the notification, replacing any open one; rejects when it fails, and tells every sink of a failure in reach and of the open that ends one. */
  register(): Promise<void> {
    return this.enqueue(() => this.open());
  }

  /** Stops updates at once and closes the notification; the subscription cannot register again. */
  release(): Promise<void> {
    this.released = true;
    this.generation += 1;
    return this.enqueue(() => this.close());
  }

  private enqueue(step: () => Promise<void>): Promise<void> {
    const result = this.queue.then(step);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async open(): Promise<void> {
    const connected = this.reach.connected;
    this.failed = false;
    try {
      await this.reopen();
    } catch (error) {
      this.failed = true;
      if (connected && !this.hasTold(error) && (await this.reach.answers())) {
        this.fail(error);
      }

      throw error;
    }

    // The new notification can end before its open resolves.
    if (!this.needsRetry) {
      this.recover();
    }
  }

  /** Whether every sink already holds the failure `error` would report. */
  private hasTold(error: unknown): boolean {
    return this.failure !== undefined && this.failure.adsError === adsErrorCode(error);
  }

  private fail(error: unknown): void {
    const failure = unreadableMessage(this.path, error);
    this.failure = failure;
    for (const sink of this.sinks) {
      sink.unreadable(failure);
    }
  }

  private recover(): void {
    if (this.failure === undefined) {
      return;
    }

    this.failure = undefined;
    const recovered: ReadableMessage = { op: "readable", path: this.path };
    for (const sink of this.sinks) {
      sink.readable(recovered);
    }
  }

  private async reopen(): Promise<void> {
    await this.close();
    if (this.released) {
      return;
    }

    const generation = this.generation;
    this.handle = await this.ads.subscribe(
      this.path,
      this.cycleTimeMs,
      (value) => {
        this.receive(generation, value);
      },
      (error) => {
        this.lose(generation, error);
      },
    );
  }

  private async close(): Promise<void> {
    this.generation += 1;
    const handle = this.handle;
    this.handle = undefined;
    if (handle === undefined) {
      return;
    }

    await this.ads.unsubscribe(handle);
  }

  /** Takes the end of the open notification; the next `register` releases it and opens another. */
  private lose(generation: number, error: unknown): void {
    if (generation !== this.generation) {
      return;
    }

    this.failed = true;
    if (!this.hasTold(error)) {
      this.fail(error);
    }
  }

  private receive(generation: number, value: unknown): void {
    if (generation !== this.generation) {
      return;
    }

    this.lastSeq += 1;
    const update: ValueUpdate = { path: this.path, seq: this.lastSeq, value };
    this.latest = update;
    for (const sink of this.sinks) {
      sink.push(update);
    }
  }
}
