import type { GatewayMessage } from "@twincat-ts/protocol";

import type { AdsConnection, AdsPort, RemoveListener } from "../ads/ads-port.ts";
import { PlcState, type PlcStateChange } from "../ads/plc-state.ts";
import { DriftWatcher } from "../drift/drift-watcher.ts";

/** The `status` message the monitor reports to every client. */
export type StatusMessage = Extract<GatewayMessage, { op: "status" }>;

/** Receives each status the monitor reports. */
export type StatusListener = (status: StatusMessage) => void;

/** The subscriptions the monitor keeps alive across PLC restarts, reconnects and online changes. */
export interface MonitoredSubscriptions {
  /** Paths that have at least one subscriber. */
  subscribedPaths(): readonly string[];

  /** Opens a fresh ADS notification for each of `paths`, replacing the one the PLC dropped. */
  reregister(paths: readonly string[]): Promise<void>;

  /** Opens up to `limit` notifications that failed to open or ended, taking turns across calls and leaving out `mismatched`. */
  retryFailed(limit: number, mismatched: readonly string[]): Promise<void>;
}

/** Settings for a `ConnectionMonitor`. */
export interface ConnectionMonitorOptions {
  /** Wait between connection attempts while the PLC is offline; `defaultRetryDelayMs` when omitted. */
  readonly retryDelayMs?: number;
  /** Time between turns of opening failed notifications again; `defaultReopenIntervalMs` when omitted. */
  readonly reopenIntervalMs?: number;
  /** Receives each failure of a drift check or re-registration; the next trigger retries the work. */
  readonly onError?: (error: unknown) => void;
  /** Receives why each connection attempt failed; the monitor retries after `retryDelayMs`. */
  readonly onConnectFailed?: (error: unknown) => void;
}

/** Wait between connection attempts unless configured. */
export const defaultRetryDelayMs = 1000;

/** Time between turns of opening failed notifications again, unless configured. */
export const defaultReopenIntervalMs = 2000;

/** Most failed paths, and most unset reference members, one turn opens; it bounds the ADS load however many have failed. */
export const reopensPerTurn = 16;

/**
 * The one PLC state (run, stop, offline) of a target, kept by reconnecting while offline.
 * It drives the drift watcher, and re-registers each subscription that matches on connect, on a return to Run, and when it matches again.
 * While connected it also opens failed notifications again on a timer, because the PLC reports nothing when such a path becomes readable.
 */
export class ConnectionMonitor {
  private readonly ads: AdsPort;
  private readonly subscriptions: MonitoredSubscriptions;
  private readonly drift: DriftWatcher;
  private readonly retryDelayMs: number;
  private readonly reopenIntervalMs: number;
  private readonly reportError: (error: unknown) => void;
  private readonly reportConnectFailed: (error: unknown) => void;
  private readonly statusListeners = new Set<StatusListener>();
  private readonly removeAdsListeners: RemoveListener[] = [];
  private plc: PlcState = PlcState.offline;
  private reported: StatusMessage = { op: "status", plc: PlcState.offline, mismatched: [] };
  private version = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private reopenTimer: ReturnType<typeof setInterval> | undefined;
  private reopening = false;
  private running = false;
  private work: Promise<void> = Promise.resolve();

  constructor(ads: AdsPort, subscriptions: MonitoredSubscriptions, options: ConnectionMonitorOptions = {}) {
    this.ads = ads;
    this.subscriptions = subscriptions;
    this.retryDelayMs = options.retryDelayMs ?? defaultRetryDelayMs;
    this.reopenIntervalMs = options.reopenIntervalMs ?? defaultReopenIntervalMs;
    this.reportError = options.onError ?? (() => undefined);
    this.reportConnectFailed = options.onConnectFailed ?? (() => undefined);
    this.drift = new DriftWatcher(ads, subscriptions, {
      onOnlineChange: () => {
        this.enqueue(() => this.recheck());
      },
      onError: this.reportError,
    });
  }

  /** The current PLC state and mismatched paths, as clients receive them. */
  get status(): StatusMessage {
    return { op: "status", plc: this.plc, mismatched: [...this.drift.mismatched] };
  }

  /** Symbol version of the latest connection, kept while offline, or 0 before the first connection. */
  get symbolVersion(): number {
    return this.version;
  }

  /** Calls `listener` with each status that differs from the one before. */
  onStatus(listener: StatusListener): RemoveListener {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  /** Starts watching the target and connects, retrying until the PLC answers. */
  start(): void {
    if (this.running) {
      return;
    }

    this.running = true;
    this.removeAdsListeners.push(
      this.ads.onPlcState((change) => {
        this.handlePlcState(change);
      }),
    );
    this.reopenTimer = setInterval(() => {
      this.scheduleReopen();
    }, this.reopenIntervalMs);
    this.enqueue(() => this.connect());
  }

  /** Stops reconnecting, waits for queued work and closes the connection. */
  async stop(): Promise<void> {
    this.running = false;
    clearInterval(this.reopenTimer);
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    for (const remove of this.removeAdsListeners.splice(0)) {
      remove();
    }

    await this.settled();
    await this.drift.close();
    await this.ads.disconnect();
    this.setPlc(PlcState.offline);
  }

  /** Checks newly subscribed paths against the generated types, after the work queued before. */
  track(paths: readonly string[]): Promise<void> {
    this.enqueue(() => this.checkNew(paths));
    return this.work;
  }

  /** Checks every subscribed path against changed generated types, and re-opens those that match so they decode with them. */
  layoutChanged(): void {
    this.enqueue(async () => {
      // The next connect checks and opens every path anyway.
      if (this.plc === PlcState.offline) {
        return;
      }

      await this.drift.recheck();
      this.publish();
      await this.reregister(this.activePaths());
    });
  }

  /** Stops reporting the mismatched paths that have lost their last subscriber. */
  untrack(): void {
    this.drift.forgetReleased();
    this.publish();
  }

  /** Resolves once every queued reconnect, drift check and re-registration has finished. */
  settled(): Promise<void> {
    return this.work;
  }

  private handlePlcState(change: PlcStateChange): void {
    this.setPlc(change.current);
    if (change.current === PlcState.offline) {
      this.scheduleConnect();
      return;
    }

    if (change.enteredRun) {
      this.enqueue(() => this.reregister(this.activePaths()));
    }
  }

  private async connect(): Promise<void> {
    if (!this.running) {
      return;
    }

    let connection: AdsConnection;
    try {
      connection = await this.ads.connect();
    } catch (error) {
      this.reportConnectFailed(error);
      this.scheduleConnect();
      return;
    }

    this.version = connection.symbolVersion;
    this.setPlc(connection.plcState);
    await this.drift.connected();
    this.publish();
    await this.reregister(this.activePaths());
  }

  private async recheck(): Promise<void> {
    const rematched = await this.drift.recheck();
    this.publish();
    await this.reregister(rematched);
  }

  private async checkNew(paths: readonly string[]): Promise<void> {
    // Each connect checks every subscribed path, and until then no answer says anything about their types.
    if (this.plc === PlcState.offline) {
      return;
    }

    const rematched = await this.drift.check(paths);
    this.publish();
    await this.reregister(rematched);
  }

  /** Queues one turn of opening failed notifications again, unless the last turn is still waiting or running. */
  private scheduleReopen(): void {
    if (this.reopening) {
      return;
    }

    this.reopening = true;
    this.enqueue(async () => {
      try {
        await this.reopenFailed();
      } finally {
        this.reopening = false;
      }
    });
  }

  private async reopenFailed(): Promise<void> {
    if (this.plc === PlcState.offline) {
      return;
    }

    await this.subscriptions.retryFailed(reopensPerTurn, this.drift.mismatched);
    await this.ads.retryUnsetMembers(reopensPerTurn);
  }

  private async reregister(paths: readonly string[]): Promise<void> {
    if (paths.length === 0) {
      return;
    }

    await this.subscriptions.reregister(paths);
  }

  private activePaths(): string[] {
    const mismatched = new Set(this.drift.mismatched);
    return this.subscriptions.subscribedPaths().filter((path) => !mismatched.has(path));
  }

  private scheduleConnect(): void {
    if (!this.running || this.retryTimer !== undefined) {
      return;
    }

    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      this.enqueue(() => this.connect());
    }, this.retryDelayMs);
  }

  /** Runs `task` after every task queued before it, so reactions never interleave. */
  private enqueue(task: () => Promise<void>): void {
    this.work = this.work.then(task).catch((error: unknown) => {
      this.reportError(error);
    });
  }

  private setPlc(plc: PlcState): void {
    this.plc = plc;
    this.publish();
  }

  /** Reports the current status to every listener when it differs from the last one reported. */
  private publish(): void {
    const status = this.status;
    const unchanged = status.plc === this.reported.plc && samePaths(status.mismatched, this.reported.mismatched);
    if (unchanged) {
      return;
    }

    this.reported = status;
    for (const listener of [...this.statusListeners]) {
      listener(status);
    }
  }
}

function samePaths(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((path) => right.includes(path));
}
