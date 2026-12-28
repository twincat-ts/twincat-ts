import type { GatewayMessage } from "@twincat-ts/protocol";

import type { AdsPort, RemoveListener } from "./ads/ads-port.ts";
import { PlcState } from "./ads/plc-state.ts";
import type { GatewayConfig } from "./config.ts";
import {
  ConnectionMonitor,
  type MonitoredSubscriptions,
  type StatusListener,
  type StatusMessage,
} from "./connection/connection-monitor.ts";
import { AllowAllPolicy, type AccessPolicy } from "./policy/access-policy.ts";
import {
  ClientSession,
  type ErrorReporter,
  type MessageSender,
  type SessionSubscriptions,
} from "./server/client-session.ts";
import { GatewayServer, type ListenOptions } from "./server/gateway-server.ts";
import type { TargetReach, ValueSink } from "./subscriptions/path-subscription.ts";
import { SubscriptionRegistry, type PathFailure } from "./subscriptions/subscription-registry.ts";

/** The `hello` message each client receives first. */
export type HelloMessage = Extract<GatewayMessage, { op: "hello" }>;

/** What a `Gateway` serves and how. */
export interface GatewayOptions {
  /** The one ADS target the gateway serves. */
  readonly ads: AdsPort;
  /** Target name and notification cycle time. */
  readonly config: GatewayConfig;
  /** Decides each read, subscribe and write; `AllowAllPolicy` when omitted. */
  readonly policy?: AccessPolicy;
  /** Websocket address; the one `config` names when omitted. */
  readonly listen?: ListenOptions;
  /** Wait between connection attempts while the PLC is offline; `defaultRetryDelayMs` when omitted. */
  readonly retryDelayMs?: number;
  /** Time between turns of opening failed notifications again; `defaultReopenIntervalMs` when omitted. */
  readonly reopenIntervalMs?: number;
  /** Receives failures no client message can carry, such as a notification that failed to open; ignored when omitted. */
  readonly onError?: ErrorReporter;
  /** Receives why each connection attempt failed; the gateway keeps retrying. */
  readonly onConnectFailed?: ErrorReporter;
  /** Receives the origin of each web page that was refused, because it is neither local nor in `listen.allowedOrigins`. */
  readonly onPageRefused?: (origin: string) => void;
}

/**
 * Serves one ADS target to websocket clients: shared subscriptions, reads, ordered writes and PLC status.
 * It keeps the PLC connection alive and re-registers subscriptions across Stop/Run, reconnects and online changes.
 */
export class Gateway {
  private readonly target: string;
  private readonly monitor: ConnectionMonitor;
  private readonly server: GatewayServer;

  constructor(options: GatewayOptions) {
    const onError = options.onError ?? (() => undefined);
    const policy = options.policy ?? new AllowAllPolicy();
    const { ads, config } = options;
    const { cycleTimeMs } = config;
    this.target = config.target.name;

    const reach = new MonitoredReach(ads, () => this.monitor.status.plc !== PlcState.offline);
    const registry = new SubscriptionRegistry(ads, cycleTimeMs, reach);
    const subscriptions = new SharedSubscriptions(registry, {
      track: (paths) => this.monitor.track(paths),
      untrack: () => {
        this.monitor.untrack();
      },
      onError,
    });
    this.monitor = new ConnectionMonitor(ads, subscriptions, {
      retryDelayMs: options.retryDelayMs,
      reopenIntervalMs: options.reopenIntervalMs,
      onError,
      onConnectFailed: options.onConnectFailed,
    });
    this.server = new GatewayServer({
      listen: options.listen ?? config.listen ?? {},
      onError,
      onPageRefused: options.onPageRefused,
      openSession: (send: MessageSender) => {
        send(this.hello());
        send(this.monitor.status);
        return new ClientSession({ send, ads, subscriptions, policy, cycleTimeMs, onError });
      },
    });
    this.monitor.onStatus((status) => {
      this.server.broadcast(status);
    });
  }

  /** TCP port the gateway listens on; throws while it is stopped. */
  get port(): number {
    return this.server.port;
  }

  /** Number of clients connected. */
  get clientCount(): number {
    return this.server.clientCount;
  }

  /** The PLC state and mismatched paths, as clients receive them. */
  get status(): StatusMessage {
    return this.monitor.status;
  }

  /** Calls `listener` with each status that differs from the one before. */
  onStatus(listener: StatusListener): RemoveListener {
    return this.monitor.onStatus(listener);
  }

  /** Starts accepting clients, then connects to the PLC and keeps retrying while it is offline. */
  async start(): Promise<void> {
    await this.server.start();
    this.monitor.start();
  }

  /** Closes every client, then stops reconnecting and closes the PLC connection. */
  async stop(): Promise<void> {
    await this.server.stop();
    await this.monitor.stop();
  }

  /** Checks and re-opens every subscribed path after `ads` took a changed layout; clients stay connected. */
  layoutChanged(): void {
    this.monitor.layoutChanged();
  }

  /** Resolves once the connection work queued so far (reconnects, drift checks, re-registrations) has finished. */
  settled(): Promise<void> {
    return this.monitor.settled();
  }

  private hello(): HelloMessage {
    return { op: "hello", target: this.target, symbolVersion: this.monitor.symbolVersion, typesHash: "" };
  }
}

/**
 * The target's reach as the monitor reports it, confirmed by a round trip.
 * The connection can take seconds to report a drop, and a failed open in that window must not read as news about the path.
 */
class MonitoredReach implements TargetReach {
  private readonly ads: AdsPort;
  private readonly online: () => boolean;
  private probe: Promise<boolean> | undefined;

  constructor(ads: AdsPort, online: () => boolean) {
    this.ads = ads;
    this.online = online;
  }

  get connected(): boolean {
    return this.online();
  }

  /** Shares one round trip across the failures that arrive while it runs. */
  answers(): Promise<boolean> {
    this.probe ??= this.roundTrip().finally(() => {
      this.probe = undefined;
    });
    return this.probe;
  }

  /** Opens and closes a notification on the online-change count, which every PLC has whatever the failed path's trouble is. */
  private async roundTrip(): Promise<boolean> {
    try {
      const handle = await this.ads.watchOnlineChanges(() => undefined);
      await this.ads.unsubscribe(handle);
    } catch {
      return false;
    }

    return this.online();
  }
}

/** What a `SharedSubscriptions` reports to. */
interface SubscriptionWatch {
  /** Checks newly subscribed paths against the generated types. */
  readonly track: (paths: readonly string[]) => Promise<void>;
  /** Called after paths lost a subscriber, so the ones with none left stop counting as mismatched. */
  readonly untrack: () => void;
  readonly onError: ErrorReporter;
}

/**
 * The registry as the sessions and the monitor share it: each newly opened path is checked against the generated types.
 * Re-registration failures go to `onError`, and the monitor's timer retries them.
 */
class SharedSubscriptions implements SessionSubscriptions, MonitoredSubscriptions {
  private readonly registry: SubscriptionRegistry;
  private readonly watch: SubscriptionWatch;

  constructor(registry: SubscriptionRegistry, watch: SubscriptionWatch) {
    this.registry = registry;
    this.watch = watch;
  }

  subscribedPaths(): string[] {
    return this.registry.subscribedPaths();
  }

  async reregister(paths: readonly string[]): Promise<void> {
    const failures = await this.registry.reregister(paths);
    for (const failure of failures) {
      this.watch.onError(new Error(`Re-registering "${failure.path}" failed.`, { cause: failure.error }));
    }
  }

  retryFailed(limit: number, mismatched: readonly string[]): Promise<void> {
    return this.registry.retryFailed(limit, mismatched);
  }

  subscribe(sink: ValueSink, paths: readonly string[]): Promise<PathFailure[]> {
    const unique = [...new Set(paths)];
    const fresh = unique.filter((path) => this.registry.subscriberCount(path) === 0);
    const opening = this.registry.subscribe(sink, paths);
    // The check queues behind the monitor's work, so an online change reported after this subscribe covers these paths.
    if (fresh.length > 0) {
      void this.watch.track(fresh);
    }

    return opening;
  }

  unsubscribe(sink: ValueSink, paths: readonly string[]): Promise<PathFailure[]> {
    // The registry drops the paths before it returns, so the list is current while their notifications still close.
    const closing = this.registry.unsubscribe(sink, paths);
    this.watch.untrack();
    return closing;
  }

  unsubscribeAll(sink: ValueSink): Promise<PathFailure[]> {
    const closing = this.registry.unsubscribeAll(sink);
    this.watch.untrack();
    return closing;
  }
}
