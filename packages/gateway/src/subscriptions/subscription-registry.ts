import type { AdsPort } from "../ads/ads-port.ts";
import { Rotation } from "../ads/rotation.ts";
import { assumedReach, PathSubscription, type TargetReach, type ValueSink } from "./path-subscription.ts";

/** A path whose notification failed to open or close. */
export interface PathFailure {
  /** Exact symbol path. */
  readonly path: string;
  /** What the target rejected the operation with. */
  readonly error: unknown;
}

/**
 * Shares one ADS notification per exact path string across every sink, ref-counted by the sinks subscribed.
 * A path whose notification fails to open or ends stays subscribed, so `retryFailed` opens it again; its sinks hear of a failure in reach and of the open that ends one.
 */
export class SubscriptionRegistry {
  private readonly ads: AdsPort;
  private readonly cycleTimeMs: number;
  private readonly reach: TargetReach;
  private readonly subscriptions = new Map<string, PathSubscription>();
  private readonly releasedSeqs = new Map<string, number>();
  private readonly retryTurns = new Rotation<PathSubscription>();

  /**
   * @param ads Target every notification opens on.
   * @param cycleTimeMs Cycle time at which the PLC checks each subscribed value for a change.
   * @param reach Decides whether a failed open is news about the path.
   */
  constructor(ads: AdsPort, cycleTimeMs: number, reach = assumedReach) {
    this.ads = ads;
    this.cycleTimeMs = cycleTimeMs;
    this.reach = reach;
  }

  /** Every path with at least one subscriber. */
  subscribedPaths(): string[] {
    return [...this.subscriptions.keys()];
  }

  /** Number of sinks subscribed to `path`. */
  subscriberCount(path: string): number {
    return this.subscriptions.get(path)?.sinkCount ?? 0;
  }

  /** Subscribes `sink` to `paths`, opening the notification of each path it is first on; resolves with the paths that failed. */
  subscribe(sink: ValueSink, paths: readonly string[]): Promise<PathFailure[]> {
    const opening: PathSubscription[] = [];
    for (const path of paths) {
      const existing = this.subscriptions.get(path);
      const subscription = existing ?? this.create(path);
      if (existing === undefined) {
        opening.push(subscription);
      }

      subscription.add(sink);
    }

    return attemptEach(opening, (subscription) => subscription.register());
  }

  /** Unsubscribes `sink` from `paths`, closing the notification of each path it was last on; resolves with the paths that failed. */
  unsubscribe(sink: ValueSink, paths: readonly string[]): Promise<PathFailure[]> {
    const closing: PathSubscription[] = [];
    for (const path of paths) {
      const subscription = this.subscriptions.get(path);
      if (subscription === undefined || !subscription.has(sink)) {
        continue;
      }

      subscription.remove(sink);
      if (subscription.sinkCount === 0) {
        closing.push(subscription);
      }
    }

    return attemptEach(closing, (subscription) => this.release(subscription));
  }

  /** Unsubscribes `sink` from every path it holds, as when its client leaves. */
  unsubscribeAll(sink: ValueSink): Promise<PathFailure[]> {
    return this.unsubscribe(sink, this.subscribedPaths());
  }

  /** Opens a fresh notification for each subscribed path in `paths`; resolves with the paths that failed. */
  reregister(paths: readonly string[]): Promise<PathFailure[]> {
    const subscriptions = paths.flatMap((path) => this.subscriptions.get(path) ?? []);
    return attemptEach(subscriptions, (subscription) => subscription.register());
  }

  /** Opens a fresh notification for every subscribed path, as after a reconnect; resolves with the paths that failed. */
  reregisterAll(): Promise<PathFailure[]> {
    return this.reregister(this.subscribedPaths());
  }

  /**
   * Opens up to `limit` of the paths whose notification failed to open or ended, taking turns across calls and leaving out `excluded`.
   * One that fails again stays for a later turn.
   */
  async retryFailed(limit: number, excluded: readonly string[]): Promise<void> {
    const failed = [...this.subscriptions.values()].filter(
      (subscription) => subscription.needsRetry && !excluded.includes(subscription.path),
    );
    const turn = this.retryTurns.take(failed, limit);
    await attemptEach(turn, (subscription) => subscription.register());
  }

  private create(path: string): PathSubscription {
    const lastSeq = this.releasedSeqs.get(path) ?? 0;
    const subscription = new PathSubscription(this.ads, path, this.cycleTimeMs, lastSeq, this.reach);
    this.subscriptions.set(path, subscription);
    return subscription;
  }

  private release(subscription: PathSubscription): Promise<void> {
    this.subscriptions.delete(subscription.path);
    const closed = subscription.release();
    // A client keeps the highest seq it has seen for a path, so a later notification on it must continue from there.
    if (subscription.seq > 0) {
      this.releasedSeqs.set(subscription.path, subscription.seq);
    }

    return closed;
  }
}

/** Runs `step` on every subscription at once and collects the ones it rejected for. */
async function attemptEach(
  subscriptions: readonly PathSubscription[],
  step: (subscription: PathSubscription) => Promise<void>,
): Promise<PathFailure[]> {
  const outcomes = await Promise.all(
    subscriptions.map(async (subscription): Promise<PathFailure | undefined> => {
      try {
        await step(subscription);
        return undefined;
      } catch (error) {
        return { path: subscription.path, error };
      }
    }),
  );

  return outcomes.filter((outcome) => outcome !== undefined);
}
