import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeAds, type FakeAdsOptions } from "../ads/fake-ads.ts";
import { PlcState } from "../ads/plc-state.ts";
import {
  ConnectionMonitor,
  defaultReopenIntervalMs,
  type MonitoredSubscriptions,
  reopensPerTurn,
  type StatusMessage,
} from "./connection-monitor.ts";

const speed = "MAIN.fSpeed";
const status = "GVL.stStatus";
const retryDelayMs = 500;

/** Subscriptions that record each re-registration the monitor asks for. */
class RecordingSubscriptions implements MonitoredSubscriptions {
  /** Paths the fake reports as subscribed. */
  paths: string[];
  /** The path lists of each `reregister` call, oldest first. */
  readonly reregistered: string[][] = [];
  /** What each `retryFailed` call was given, oldest first. */
  readonly retries: { limit: number; mismatched: string[] }[] = [];

  constructor(paths: string[]) {
    this.paths = paths;
  }

  subscribedPaths(): readonly string[] {
    return this.paths;
  }

  reregister(paths: readonly string[]): Promise<void> {
    this.reregistered.push([...paths]);
    return Promise.resolve();
  }

  retryFailed(limit: number, mismatched: readonly string[]): Promise<void> {
    this.retries.push({ limit, mismatched: [...mismatched] });
    return Promise.resolve();
  }
}

/** A monitor over a fake holding `speed` and `status`, both subscribed, recording every status it reports. */
function monitorOver(options: FakeAdsOptions = {}) {
  const fake = new FakeAds(options);
  fake.define(speed, { typeName: "LREAL", byteSize: 8, value: 0 });
  fake.define(status, { typeName: "ST_Status", byteSize: 4, value: { bReady: false } });
  const subscriptions = new RecordingSubscriptions([speed, status]);
  const errors: unknown[] = [];
  const connectFailures: unknown[] = [];
  const monitor = new ConnectionMonitor(fake, subscriptions, {
    retryDelayMs,
    onError: (error) => errors.push(error),
    onConnectFailed: (error) => connectFailures.push(error),
  });
  const statuses: StatusMessage[] = [];
  monitor.onStatus((next) => statuses.push(next));
  return { fake, subscriptions, monitor, statuses, errors, connectFailures };
}

/** The status message for `plc` and `mismatched`. */
function statusOf(plc: PlcState, mismatched: string[] = []): StatusMessage {
  return { op: "status", plc, mismatched };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ConnectionMonitor connecting", () => {
  it("starts offline and reports Run once connected", async () => {
    const { monitor, statuses } = monitorOver();

    expect(monitor.status).toEqual(statusOf(PlcState.offline));

    monitor.start();
    await monitor.settled();

    expect(monitor.status).toEqual(statusOf(PlcState.run));
    expect(statuses).toEqual([statusOf(PlcState.run)]);
  });

  it("re-registers every subscription on connect", async () => {
    const { monitor, subscriptions } = monitorOver();

    monitor.start();
    await monitor.settled();

    expect(subscriptions.reregistered).toEqual([[speed, status]]);
  });

  it("reports Stop when the PLC answers with its program stopped", async () => {
    const { monitor } = monitorOver({ plcState: PlcState.stop });

    monitor.start();
    await monitor.settled();

    expect(monitor.status).toEqual(statusOf(PlcState.stop));
  });

  it("retries on the retry delay until the PLC answers", async () => {
    const { fake, monitor, subscriptions } = monitorOver({ plcState: PlcState.offline });
    monitor.start();
    await monitor.settled();

    expect(monitor.status.plc).toBe(PlcState.offline);

    await vi.advanceTimersByTimeAsync(retryDelayMs);

    expect(monitor.status.plc).toBe(PlcState.offline);

    fake.setPlcState(PlcState.run);
    await vi.advanceTimersByTimeAsync(retryDelayMs - 1);

    expect(fake.connected).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await monitor.settled();

    expect(monitor.status.plc).toBe(PlcState.run);
    expect(subscriptions.reregistered).toEqual([[speed, status]]);
  });

  it("reports why a connect failed apart from the errors, and checks no path until one succeeds", async () => {
    const { fake, monitor, errors, connectFailures } = monitorOver();
    const refusal = new Error("No route.");
    fake.rejectNext("connect", refusal);
    const checkPaths = vi.spyOn(fake, "checkPaths");

    monitor.start();
    await monitor.track([speed]);

    expect(connectFailures).toEqual([refusal]);
    expect(checkPaths).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(retryDelayMs);
    await monitor.settled();

    expect(errors).toEqual([]);
    expect(monitor.status.plc).toBe(PlcState.run);
  });
});

describe("ConnectionMonitor PLC state", () => {
  it("re-registers every subscription on a return to Run from Stop", async () => {
    const { fake, monitor, subscriptions, statuses } = monitorOver();
    monitor.start();
    await monitor.settled();

    fake.setPlcState(PlcState.stop);
    fake.setPlcState(PlcState.run);
    await monitor.settled();

    expect(statuses.map((next) => next.plc)).toEqual([PlcState.run, PlcState.stop, PlcState.run]);
    expect(subscriptions.reregistered).toEqual([
      [speed, status],
      [speed, status],
    ]);
  });

  it("reconnects after a drop to offline and re-registers every subscription", async () => {
    const { fake, monitor, subscriptions } = monitorOver();
    monitor.start();
    await monitor.settled();

    fake.setPlcState(PlcState.offline);

    expect(monitor.status.plc).toBe(PlcState.offline);

    fake.setPlcState(PlcState.run);
    await vi.advanceTimersByTimeAsync(retryDelayMs);
    await monitor.settled();

    expect(fake.connected).toBe(true);
    expect(monitor.status.plc).toBe(PlcState.run);
    expect(subscriptions.reregistered).toEqual([
      [speed, status],
      [speed, status],
    ]);
  });

  it("reports a status only when it changes", async () => {
    const { fake, monitor, statuses } = monitorOver();
    monitor.start();
    await monitor.settled();

    fake.onlineChange();
    await monitor.settled();

    expect(statuses).toEqual([statusOf(PlcState.run)]);
  });

  it("stops reconnecting once stopped", async () => {
    const { fake, monitor, statuses } = monitorOver();
    monitor.start();
    await monitor.settled();
    fake.setPlcState(PlcState.offline);

    await monitor.stop();
    fake.setPlcState(PlcState.run);
    await vi.advanceTimersByTimeAsync(retryDelayMs * 3);

    expect(fake.connected).toBe(false);
    expect(statuses.at(-1)).toEqual(statusOf(PlcState.offline));
  });

  it("reports a failed re-registration and recovers on the next return to Run", async () => {
    const { fake, monitor, subscriptions, errors } = monitorOver();
    const failure = new Error("Notification refused.");
    monitor.start();
    await monitor.settled();
    vi.spyOn(subscriptions, "reregister").mockRejectedValueOnce(failure);

    fake.setPlcState(PlcState.stop);
    fake.setPlcState(PlcState.run);
    await monitor.settled();

    expect(errors).toEqual([failure]);

    fake.setPlcState(PlcState.stop);
    fake.setPlcState(PlcState.run);
    await monitor.settled();

    expect(subscriptions.reregistered.at(-1)).toEqual([speed, status]);
  });
});

describe("ConnectionMonitor symbol version", () => {
  it("holds 0 before the first connection and the connection's version after it", async () => {
    const { monitor } = monitorOver({ symbolVersion: 7 });

    expect(monitor.symbolVersion).toBe(0);

    monitor.start();
    await monitor.settled();

    expect(monitor.symbolVersion).toBe(7);
  });

  it("keeps the last version while offline and takes the new one on reconnect", async () => {
    const { fake, monitor } = monitorOver({ symbolVersion: 7 });
    monitor.start();
    await monitor.settled();

    fake.setPlcState(PlcState.offline);
    fake.setSymbolVersion(12);

    expect(monitor.symbolVersion).toBe(7);

    fake.setPlcState(PlcState.run);
    await vi.advanceTimersByTimeAsync(retryDelayMs);
    await monitor.settled();

    expect(monitor.symbolVersion).toBe(12);
  });
});

describe("ConnectionMonitor drift", () => {
  it("opens the online-change notification on connect and again on every reconnect", async () => {
    const { fake, monitor } = monitorOver();
    monitor.start();
    await monitor.settled();

    expect(fake.onlineChangeWatchCount).toBe(1);

    fake.setPlcState(PlcState.offline);

    expect(fake.onlineChangeWatchCount).toBe(0);

    fake.setPlcState(PlcState.run);
    await vi.advanceTimersByTimeAsync(retryDelayMs);
    await monitor.settled();

    expect(fake.onlineChangeWatchCount).toBe(1);
  });

  it("marks only the path whose type an online change alters, and keeps the other notification open", async () => {
    const { fake, monitor, subscriptions } = monitorOver();
    monitor.start();
    await monitor.settled();
    await fake.subscribe(speed, 10, () => undefined);
    await fake.subscribe(status, 10, () => undefined);

    fake.changeType("ST_Status");
    fake.onlineChange();
    await monitor.settled();

    expect(monitor.status).toEqual(statusOf(PlcState.run, [status]));
    expect(fake.activeSubscriptions(speed)).toHaveLength(1);
    expect(fake.activeSubscriptions(status)).toEqual([]);
    expect(subscriptions.reregistered).toEqual([[speed, status]]);
  });

  it("marks nothing when an online change alters a type no path uses", async () => {
    const { fake, monitor, statuses } = monitorOver();
    monitor.start();
    await monitor.settled();
    await fake.subscribe(speed, 10, () => undefined);
    await fake.subscribe(status, 10, () => undefined);

    fake.changeType("ST_Unused");
    fake.onlineChange();
    await monitor.settled();

    expect(statuses).toEqual([statusOf(PlcState.run)]);
    expect(fake.activeSubscriptions()).toHaveLength(2);
  });

  it("re-registers a path that matches again and takes it off the mismatched list", async () => {
    const { fake, monitor, subscriptions } = monitorOver();
    monitor.start();
    await monitor.settled();
    fake.changeType("ST_Status");
    fake.onlineChange();
    await monitor.settled();

    fake.restoreType("ST_Status");
    fake.onlineChange();
    await monitor.settled();

    expect(monitor.status.mismatched).toEqual([]);
    expect(subscriptions.reregistered.at(-1)).toEqual([status]);
  });

  it("checks only the subscribed paths", async () => {
    const { fake, monitor, subscriptions } = monitorOver();
    subscriptions.paths = [speed];
    monitor.start();
    await monitor.settled();
    const checkPaths = vi.spyOn(fake, "checkPaths");

    fake.changeType("ST_Status");
    fake.onlineChange();
    await monitor.settled();

    expect(checkPaths.mock.calls).toEqual([[[speed]]]);
    expect(monitor.status.mismatched).toEqual([]);
  });

  it("leaves a mismatched path out of the re-registration on a return to Run", async () => {
    const { fake, monitor, subscriptions } = monitorOver();
    monitor.start();
    await monitor.settled();
    fake.changeType("ST_Status");
    fake.onlineChange();

    fake.setPlcState(PlcState.stop);
    fake.setPlcState(PlcState.run);
    await monitor.settled();

    expect(subscriptions.reregistered.at(-1)).toEqual([speed]);
  });

  it("checks every subscribed path on reconnect and re-registers only the matching ones", async () => {
    const { fake, monitor, subscriptions } = monitorOver();
    monitor.start();
    await monitor.settled();
    fake.setPlcState(PlcState.offline);

    fake.define(speed, { typeName: "REAL", byteSize: 4, value: 0 });
    fake.setPlcState(PlcState.run);
    await vi.advanceTimersByTimeAsync(retryDelayMs);
    await monitor.settled();

    expect(monitor.status).toEqual(statusOf(PlcState.run, [speed]));
    expect(subscriptions.reregistered.at(-1)).toEqual([status]);
  });

  it("checks a path tracked after connect and adds it to the mismatched list", async () => {
    const { fake, monitor, subscriptions } = monitorOver();
    subscriptions.paths = [speed];
    monitor.start();
    await monitor.settled();
    fake.changeType("ST_Status");

    subscriptions.paths = [speed, status];
    await monitor.track([status]);

    expect(monitor.status.mismatched).toEqual([status]);
  });

  it("reports a failed online-change notification and still re-registers every subscription", async () => {
    const { fake, monitor, subscriptions, errors } = monitorOver();
    const failure = new Error("No such symbol.");
    fake.rejectNext("watchOnlineChanges", failure);

    monitor.start();
    await monitor.settled();

    expect(errors).toEqual([failure]);
    expect(subscriptions.reregistered).toEqual([[speed, status]]);
  });

  it("releases the online-change notification on stop", async () => {
    const { fake, monitor } = monitorOver();
    monitor.start();
    await monitor.settled();
    const unsubscribe = vi.spyOn(fake, "unsubscribe");

    await monitor.stop();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(fake.onlineChangeWatchCount).toBe(0);
  });
});

describe("ConnectionMonitor opening failed notifications again", () => {
  it("takes a bounded turn on each interval while connected, leaving out the mismatched paths", async () => {
    const { fake, subscriptions, monitor } = monitorOver();
    const retryUnsetMembers = vi.spyOn(fake, "retryUnsetMembers");
    fake.changeType("ST_Status");
    monitor.start();
    await monitor.settled();
    expect(subscriptions.retries).toEqual([]);

    await vi.advanceTimersByTimeAsync(2 * defaultReopenIntervalMs);

    const turn = { limit: reopensPerTurn, mismatched: [status] };
    expect(subscriptions.retries).toEqual([turn, turn]);
    expect(retryUnsetMembers.mock.calls).toEqual([[reopensPerTurn], [reopensPerTurn]]);
    await monitor.stop();
  });

  it("asks for nothing while offline or once stopped", async () => {
    const { fake, subscriptions, monitor } = monitorOver({ plcState: PlcState.offline });
    monitor.start();
    await vi.advanceTimersByTimeAsync(2 * defaultReopenIntervalMs);
    expect(subscriptions.retries).toEqual([]);

    fake.setPlcState(PlcState.run);
    await vi.advanceTimersByTimeAsync(retryDelayMs);
    await monitor.stop();
    const before = subscriptions.retries.length;
    await vi.advanceTimersByTimeAsync(2 * defaultReopenIntervalMs);

    expect(subscriptions.retries).toHaveLength(before);
  });

  it("starts no turn while the last one is still running", async () => {
    const { subscriptions, monitor } = monitorOver();
    const running = Promise.withResolvers<undefined>();
    const retryFailed = vi.spyOn(subscriptions, "retryFailed").mockReturnValue(running.promise);
    monitor.start();
    await monitor.settled();

    await vi.advanceTimersByTimeAsync(5 * defaultReopenIntervalMs);
    expect(retryFailed).toHaveBeenCalledTimes(1);

    running.resolve(undefined);
    await vi.advanceTimersByTimeAsync(defaultReopenIntervalMs);

    expect(retryFailed).toHaveBeenCalledTimes(2);
    await monitor.stop();
  });
});

describe("ConnectionMonitor after the generated types changed", () => {
  it("checks every subscribed path and re-opens the ones that match", async () => {
    const { fake, subscriptions, monitor, statuses } = monitorOver();
    monitor.start();
    await monitor.settled();
    subscriptions.reregistered.length = 0;
    // The PLC still runs the build from before, so the new types of one path are ahead of it.
    fake.changeType("ST_Status");

    monitor.layoutChanged();
    await monitor.settled();

    expect(statuses.at(-1)).toEqual(statusOf(PlcState.run, [status]));
    expect(subscriptions.reregistered).toEqual([[speed]]);
    await monitor.stop();
  });

  it("leaves everything to the next connect while offline", async () => {
    const { subscriptions, monitor } = monitorOver({ plcState: PlcState.offline });
    monitor.start();
    await monitor.settled();

    monitor.layoutChanged();
    await monitor.settled();

    expect(subscriptions.reregistered).toEqual([]);
    await monitor.stop();
  });
});
