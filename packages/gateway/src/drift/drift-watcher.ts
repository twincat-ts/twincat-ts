import type { AdsPort, DriftCheck, SubscriptionHandle } from "../ads/ads-port.ts";

/** The paths every connect and online change checks. */
export interface WatchedPaths {
  /** Paths that have at least one subscriber. */
  subscribedPaths(): readonly string[];
}

/** What a `DriftWatcher` reports to its owner. */
export interface DriftWatcherHandlers {
  /** Called on each increment of the online-change count; the owner queues `recheck`. */
  readonly onOnlineChange: () => void;
  /** Receives each failure to open or release the online-change notification. */
  readonly onError: (error: unknown) => void;
}

/**
 * The drift triggers of one target: each connect, each increment of the online-change count, and each newly subscribed path.
 * It keeps the subscribed paths that mismatch, and owns the current connection's notification on the online-change count.
 */
export class DriftWatcher {
  readonly #ads: AdsPort;
  readonly #paths: WatchedPaths;
  readonly #handlers: DriftWatcherHandlers;
  #mismatched: string[] = [];
  #watch: SubscriptionHandle | undefined;

  constructor(ads: AdsPort, paths: WatchedPaths, handlers: DriftWatcherHandlers) {
    this.#ads = ads;
    this.#paths = paths;
    this.#handlers = handlers;
  }

  /** Subscribed paths whose PLC types differ from the generated ones, in the order the latest checks found them. */
  get mismatched(): readonly string[] {
    return this.#mismatched;
  }

  /** Opens the new connection's online-change notification, then checks every subscribed path; resolves with the paths that match again. */
  async connected(): Promise<string[]> {
    await this.close();
    try {
      this.#watch = await this.#ads.watchOnlineChanges(() => {
        this.#handlers.onOnlineChange();
      });
    } catch (error) {
      this.#handlers.onError(error);
    }

    return this.recheck();
  }

  /** Checks every subscribed path; resolves with the paths that were mismatched and match again. */
  async recheck(): Promise<string[]> {
    const check = await this.#check(this.#paths.subscribedPaths());
    const rematched = this.#rematched(check);
    this.#keep(check.mismatched);
    return rematched;
  }

  /** Checks newly subscribed `paths`; resolves with those that were mismatched and match again. */
  async check(paths: readonly string[]): Promise<string[]> {
    const check = await this.#check(paths);
    const rematched = this.#rematched(check);
    const others = this.#mismatched.filter((path) => !paths.includes(path));
    this.#keep([...others, ...check.mismatched]);
    return rematched;
  }

  /** Forgets the mismatched paths that have lost their last subscriber. */
  forgetReleased(): void {
    this.#keep(this.#mismatched);
  }

  /** Releases the online-change notification; one the connection already ended releases quietly. */
  async close(): Promise<void> {
    const watch = this.#watch;
    this.#watch = undefined;
    if (watch === undefined) {
      return;
    }

    try {
      await this.#ads.unsubscribe(watch);
    } catch (error) {
      this.#handlers.onError(error);
    }
  }

  /** Keeps `mismatched` as the list, without the paths nobody subscribes to, which can have left while a check ran. */
  #keep(mismatched: readonly string[]): void {
    const subscribed = new Set(this.#paths.subscribedPaths());
    this.#mismatched = mismatched.filter((path) => subscribed.has(path));
  }

  #check(paths: readonly string[]): Promise<DriftCheck> {
    if (paths.length === 0) {
      return Promise.resolve({ matched: [], mismatched: [] });
    }

    return this.#ads.checkPaths(paths);
  }

  #rematched(check: DriftCheck): string[] {
    return this.#mismatched.filter((path) => check.matched.includes(path));
  }
}
