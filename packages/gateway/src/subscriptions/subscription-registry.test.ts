import type { ReadableMessage, UnreadableMessage } from "@twincat-ts/protocol";
import { describe, expect, it, vi } from "vitest";

import { FakeAds } from "../ads/fake-ads.ts";
import { PlcState } from "../ads/plc-state.ts";
import { subscribeFailedReason, type ValueSink, type ValueUpdate } from "./path-subscription.ts";
import { SubscriptionRegistry } from "./subscription-registry.ts";

const speed = "MAIN.fSpeed";
const cell = "GVL.m[1,2].x";
const cycleTimeMs = 10;

/** A sink that keeps every update it receives. */
class RecordingSink implements ValueSink {
  readonly updates: ValueUpdate[] = [];
  readonly failures: UnreadableMessage[] = [];
  readonly recoveries: ReadableMessage[] = [];

  push(update: ValueUpdate): void {
    this.updates.push(update);
  }

  unreadable(message: UnreadableMessage): void {
    this.failures.push(message);
  }

  readable(message: ReadableMessage): void {
    this.recoveries.push(message);
  }
}

/** A connected fake holding `speed` and `cell` at 0, with a registry over it. */
async function connectedRegistry(): Promise<{ fake: FakeAds; registry: SubscriptionRegistry }> {
  const fake = new FakeAds();
  fake.define(speed, { typeName: "LREAL", byteSize: 8, value: 0 });
  fake.define(cell, { typeName: "INT", byteSize: 2, value: 0 });
  await fake.connect();
  return { fake, registry: new SubscriptionRegistry(fake, cycleTimeMs) };
}

describe("SubscriptionRegistry ref-counting", () => {
  it("opens one notification per path for its first subscriber", async () => {
    const { fake, registry } = await connectedRegistry();
    const sink = new RecordingSink();

    const failures = await registry.subscribe(sink, [speed, cell]);

    expect(failures).toEqual([]);
    expect(fake.activeSubscriptions(speed)).toEqual([expect.objectContaining({ cycleTimeMs })]);
    expect(fake.activeSubscriptions(cell)).toHaveLength(1);
    expect(registry.subscribedPaths()).toEqual([speed, cell]);
  });

  it("shares one notification across sinks that subscribe at the same time", async () => {
    const { fake, registry } = await connectedRegistry();
    const first = new RecordingSink();
    const second = new RecordingSink();

    await Promise.all([registry.subscribe(first, [speed]), registry.subscribe(second, [speed])]);
    fake.setValue(speed, 3);

    expect(fake.activeSubscriptions(speed)).toHaveLength(1);
    expect(registry.subscriberCount(speed)).toBe(2);
    expect(first.updates).toEqual(second.updates);
    expect(first.updates.at(-1)).toEqual({ path: speed, seq: 2, value: 3 });
  });

  it("pushes the current value to a late subscriber at once", async () => {
    const { fake, registry } = await connectedRegistry();
    await registry.subscribe(new RecordingSink(), [speed]);
    fake.setValue(speed, 5);
    const late = new RecordingSink();

    const subscribing = registry.subscribe(late, [speed]);

    expect(late.updates).toEqual([{ path: speed, seq: 2, value: 5 }]);
    await subscribing;
    expect(fake.activeSubscriptions(speed)).toHaveLength(1);
  });

  it("keeps the notification open until the last subscriber leaves", async () => {
    const { fake, registry } = await connectedRegistry();
    const first = new RecordingSink();
    const second = new RecordingSink();
    await registry.subscribe(first, [speed]);
    await registry.subscribe(second, [speed]);

    await registry.unsubscribe(first, [speed]);
    expect(fake.activeSubscriptions(speed)).toHaveLength(1);

    await registry.unsubscribe(second, [speed]);
    expect(fake.activeSubscriptions(speed)).toEqual([]);
    expect(registry.subscribedPaths()).toEqual([]);
  });

  it("ignores an unsubscribe from a sink that does not hold the path", async () => {
    const { fake, registry } = await connectedRegistry();
    await registry.subscribe(new RecordingSink(), [speed]);

    const failures = await registry.unsubscribe(new RecordingSink(), [speed, cell]);

    expect(failures).toEqual([]);
    expect(fake.activeSubscriptions(speed)).toHaveLength(1);
  });

  it("releases only the paths a leaving sink held alone", async () => {
    const { fake, registry } = await connectedRegistry();
    const leaving = new RecordingSink();
    await registry.subscribe(leaving, [speed, cell]);
    await registry.subscribe(new RecordingSink(), [speed]);

    await registry.unsubscribeAll(leaving);

    expect(registry.subscribedPaths()).toEqual([speed]);
    expect(fake.activeSubscriptions(cell)).toEqual([]);
  });

  it("keys paths by their exact string", async () => {
    const { fake, registry } = await connectedRegistry();
    const upper = "MAIN.FSPEED";
    fake.define(upper, { typeName: "LREAL", byteSize: 8, value: 9 });

    await registry.subscribe(new RecordingSink(), [speed, upper]);

    expect(fake.activeSubscriptions()).toHaveLength(2);
    expect(registry.subscribedPaths()).toEqual([speed, upper]);
  });
});

describe("SubscriptionRegistry seq", () => {
  it("increases seq for each path on its own", async () => {
    const { fake, registry } = await connectedRegistry();
    const sink = new RecordingSink();
    await registry.subscribe(sink, [speed, cell]);

    fake.setValue(speed, 1);
    fake.setValue(speed, 2);
    fake.setValue(cell, 1);

    const speedSeqs = sink.updates.filter((update) => update.path === speed).map((update) => update.seq);
    const cellSeqs = sink.updates.filter((update) => update.path === cell).map((update) => update.seq);
    expect(speedSeqs).toEqual([1, 2, 3]);
    expect(cellSeqs).toEqual([1, 2]);
  });

  it("continues seq when a released path is subscribed again", async () => {
    const { fake, registry } = await connectedRegistry();
    const first = new RecordingSink();
    await registry.subscribe(first, [speed]);
    fake.setValue(speed, 1);
    await registry.unsubscribe(first, [speed]);
    const second = new RecordingSink();

    await registry.subscribe(second, [speed]);

    expect(second.updates).toEqual([{ path: speed, seq: 3, value: 1 }]);
  });
});

describe("SubscriptionRegistry re-registration", () => {
  it("reopens every subscribed path after a reconnect", async () => {
    const { fake, registry } = await connectedRegistry();
    const sink = new RecordingSink();
    await registry.subscribe(sink, [speed, cell]);
    fake.setPlcState(PlcState.offline);
    fake.setPlcState(PlcState.run);
    await fake.connect();
    fake.setValue(speed, 8);

    const failures = await registry.reregisterAll();

    expect(failures).toEqual([]);
    expect(fake.activeSubscriptions()).toHaveLength(2);
    expect(sink.updates.at(-2)).toEqual({ path: speed, seq: 2, value: 8 });
    expect(sink.updates.at(-1)).toEqual({ path: cell, seq: 2, value: 0 });
  });

  it("reopens only the paths it is given", async () => {
    const { fake, registry } = await connectedRegistry();
    await registry.subscribe(new RecordingSink(), [speed, cell]);
    fake.dropSubscriptions();

    await registry.reregister([cell, "MAIN.notSubscribed"]);

    expect(fake.activeSubscriptions().map((subscription) => subscription.path)).toEqual([cell]);
  });

  it("reports a path that fails to open and retries it on the next re-registration", async () => {
    const { fake, registry } = await connectedRegistry();
    const sink = new RecordingSink();
    const added = "MAIN.nAdded";

    const failures = await registry.subscribe(sink, [added]);
    fake.define(added, { typeName: "DINT", byteSize: 4, value: 12 });
    const retryFailures = await registry.reregisterAll();

    expect(failures.map((failure) => failure.path)).toEqual([added]);
    expect(registry.subscribedPaths()).toEqual([added]);
    expect(retryFailures).toEqual([]);
    expect(sink.updates).toEqual([{ path: added, seq: 1, value: 12 }]);
  });

  it("keeps subscriptions made while offline and opens them on re-registration", async () => {
    const { fake, registry } = await connectedRegistry();
    fake.setPlcState(PlcState.offline);
    const sink = new RecordingSink();

    const failures = await registry.subscribe(sink, [speed]);
    fake.setPlcState(PlcState.run);
    await fake.connect();
    await registry.reregisterAll();

    expect(failures.map((failure) => failure.path)).toEqual([speed]);
    expect(fake.activeSubscriptions(speed)).toHaveLength(1);
    expect(sink.updates).toEqual([{ path: speed, seq: 1, value: 0 }]);
  });

  it("tells a later subscriber of a path whose open failed, until a re-registration opens it", async () => {
    const { fake, registry } = await connectedRegistry();
    fake.rejectNext("subscribe", new Error("Refused."));
    const first = new RecordingSink();
    await registry.subscribe(first, [speed]);
    const refused = { op: "unreadable", path: speed, reason: subscribeFailedReason };

    const second = new RecordingSink();
    await registry.subscribe(second, [speed]);
    expect(first.failures).toEqual([refused]);
    expect(second.failures).toEqual([refused]);

    await registry.reregister([speed]);
    const third = new RecordingSink();
    await registry.subscribe(third, [speed]);
    expect(third.failures).toEqual([]);
  });

  it("tells every subscriber of a failed path when a re-registration opens it", async () => {
    const { fake, registry } = await connectedRegistry();
    fake.rejectNext("subscribe", new Error("Refused."));
    const first = new RecordingSink();
    const second = new RecordingSink();
    await registry.subscribe(first, [speed, cell]);
    await registry.subscribe(second, [speed, cell]);

    await registry.reregisterAll();

    expect(first.recoveries).toEqual([{ op: "readable", path: speed }]);
    expect(second.recoveries).toEqual([{ op: "readable", path: speed }]);
  });

  it("tells every subscriber of a path whose re-registration fails", async () => {
    const { fake, registry } = await connectedRegistry();
    const sink = new RecordingSink();
    await registry.subscribe(sink, [speed]);
    fake.rejectNext("subscribe", new Error("Refused."));

    const failures = await registry.reregister([speed]);

    expect(failures.map((failure) => failure.path)).toEqual([speed]);
    expect(sink.failures).toEqual([{ op: "unreadable", path: speed, reason: subscribeFailedReason }]);
  });

  it("opens afresh after the last subscriber left a failed path", async () => {
    const { fake, registry } = await connectedRegistry();
    fake.rejectNext("subscribe", new Error("Refused."));
    const first = new RecordingSink();
    await registry.subscribe(first, [speed]);
    await registry.unsubscribe(first, [speed]);

    const second = new RecordingSink();
    await registry.subscribe(second, [speed]);

    expect(second.failures).toEqual([]);
    expect(fake.activeSubscriptions(speed)).toHaveLength(1);
  });
});

describe("SubscriptionRegistry retrying failed paths", () => {
  const paths = ["MAIN.a", "MAIN.b", "MAIN.c"];

  /** A registry whose sink subscribed to `paths` before the PLC had them, and the paths it opens from then on. */
  async function failedRegistry() {
    const { fake, registry } = await connectedRegistry();
    const failures = await registry.subscribe(new RecordingSink(), [speed, ...paths]);
    expect(failures.map((failure) => failure.path)).toEqual(paths);
    const opened: string[] = [];
    const subscribe = fake.subscribe.bind(fake);
    vi.spyOn(fake, "subscribe").mockImplementation((path, ...rest) => {
      opened.push(path);
      return subscribe(path, ...rest);
    });
    return { fake, registry, opened };
  }

  it("opens at most the limit in one turn, and reaches every failed path in turn", async () => {
    const { registry, opened } = await failedRegistry();

    await registry.retryFailed(2, []);
    expect(opened).toEqual(["MAIN.a", "MAIN.b"]);

    await registry.retryFailed(2, []);

    expect(opened).toEqual(["MAIN.a", "MAIN.b", "MAIN.c", "MAIN.a"]);
  });

  it("leaves out excluded paths and the ones that work", async () => {
    const { registry, opened } = await failedRegistry();

    await registry.retryFailed(10, ["MAIN.b"]);

    expect(opened).toEqual(["MAIN.a", "MAIN.c"]);
  });

  it("stops once the path opens", async () => {
    const { fake, registry, opened } = await failedRegistry();
    fake.define("MAIN.a", { typeName: "INT", byteSize: 2, value: 1 });
    // The fake keeps the verdict of the first failed open until an online change.
    fake.onlineChange();

    await registry.retryFailed(1, ["MAIN.b", "MAIN.c"]);
    await registry.retryFailed(1, ["MAIN.b", "MAIN.c"]);

    expect(opened).toEqual(["MAIN.a"]);
    expect(fake.activeSubscriptions("MAIN.a")).toHaveLength(1);
  });
});
