import type { ReadableMessage, UnreadableMessage } from "@twincat-ts/protocol";
import { describe, expect, it, vi } from "vitest";

import { FakeAds } from "../ads/fake-ads.ts";
import { PlcState } from "../ads/plc-state.ts";
import {
  PathSubscription,
  subscribeFailedReason,
  type TargetReach,
  type ValueSink,
  type ValueUpdate,
} from "./path-subscription.ts";

const speed = "MAIN.fSpeed";
const cycleTimeMs = 10;

/** A target whose reach a test states outright. */
class ScriptedReach implements TargetReach {
  connected: boolean;
  private readonly answering: boolean;

  constructor(connected: boolean, answering: boolean) {
    this.connected = connected;
    this.answering = answering;
  }

  answers(): Promise<boolean> {
    return Promise.resolve(this.answering);
  }
}

/** A sink that keeps every update, failure and recovery it receives. */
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

/** An error shaped as ads-client rejects with one carrying `errorCode`. */
function adsFailure(errorCode: number): Error {
  return Object.assign(new Error(`ADS error ${String(errorCode)}.`), { adsError: { errorCode } });
}

/** A connected fake holding `speed` at 0. */
async function connectedFake(): Promise<FakeAds> {
  const fake = new FakeAds();
  fake.define(speed, { typeName: "LREAL", byteSize: 8, value: 0 });
  await fake.connect();
  return fake;
}

describe("PathSubscription", () => {
  it("opens one notification at the cycle time and pushes the current value as seq 1", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    const sink = new RecordingSink();
    subscription.add(sink);

    await subscription.register();

    expect(fake.activeSubscriptions(speed)).toEqual([expect.objectContaining({ cycleTimeMs })]);
    expect(subscription.registered).toBe(true);
    expect(sink.updates).toEqual([{ path: speed, seq: 1, value: 0 }]);
  });

  it("increases seq with each change", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    const sink = new RecordingSink();
    subscription.add(sink);
    await subscription.register();

    fake.setValue(speed, 1.5);
    fake.setValue(speed, 2.5);

    expect(sink.updates.map((update) => update.seq)).toEqual([1, 2, 3]);
    expect(subscription.current).toEqual({ path: speed, seq: 3, value: 2.5 });
  });

  it("pushes the current value to a late sink at once", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    subscription.add(new RecordingSink());
    await subscription.register();
    fake.setValue(speed, 4);
    const late = new RecordingSink();

    subscription.add(late);

    expect(late.updates).toEqual([{ path: speed, seq: 2, value: 4 }]);
  });

  it("adds a sink only once", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    const sink = new RecordingSink();
    subscription.add(sink);
    await subscription.register();

    subscription.add(sink);

    expect(subscription.sinkCount).toBe(1);
    expect(sink.updates).toHaveLength(1);
  });

  it("stops pushing to a removed sink", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    const sink = new RecordingSink();
    subscription.add(sink);
    await subscription.register();

    subscription.remove(sink);
    fake.setValue(speed, 1);

    expect(sink.updates).toHaveLength(1);
    expect(subscription.sinkCount).toBe(0);
  });

  it("continues from the seq it starts at", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs, 41);
    const sink = new RecordingSink();
    subscription.add(sink);

    await subscription.register();

    expect(sink.updates).toEqual([{ path: speed, seq: 42, value: 0 }]);
  });

  it("closes the notification on release and pushes nothing after", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    const sink = new RecordingSink();
    subscription.add(sink);
    await subscription.register();

    await subscription.release();
    fake.setValue(speed, 1);

    expect(fake.activeSubscriptions(speed)).toEqual([]);
    expect(subscription.registered).toBe(false);
    expect(sink.updates).toHaveLength(1);
  });

  it("opens nothing when released before its register runs", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    const sink = new RecordingSink();
    subscription.add(sink);

    const registering = subscription.register();
    const releasing = subscription.release();
    await Promise.all([registering, releasing]);

    expect(fake.activeSubscriptions(speed)).toEqual([]);
    expect(sink.updates).toEqual([]);
  });

  it("closes a notification released while the target opens it", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    const subscribe = fake.subscribe.bind(fake);
    let releasing: Promise<void> | undefined;
    vi.spyOn(fake, "subscribe").mockImplementation(async (path, cycle, onValue) => {
      const handle = await subscribe(path, cycle, onValue);
      releasing = subscription.release();
      return handle;
    });

    await subscription.register();
    await releasing;

    expect(fake.activeSubscriptions(speed)).toEqual([]);
    expect(subscription.registered).toBe(false);
  });

  it("replaces its notification on register and keeps increasing seq", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    const sink = new RecordingSink();
    subscription.add(sink);
    await subscription.register();
    fake.setPlcState(PlcState.offline);
    fake.setPlcState(PlcState.run);
    await fake.connect();
    fake.setValue(speed, 7);

    await subscription.register();

    expect(fake.activeSubscriptions(speed)).toHaveLength(1);
    expect(sink.updates).toEqual([
      { path: speed, seq: 1, value: 0 },
      { path: speed, seq: 2, value: 7 },
    ]);
  });

  it("holds a single notification after registering twice", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    subscription.add(new RecordingSink());

    await Promise.all([subscription.register(), subscription.register()]);

    expect(fake.activeSubscriptions(speed)).toHaveLength(1);
  });

  it("rejects register when the PLC has no such symbol", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, "MAIN.missing", cycleTimeMs);

    await expect(subscription.register()).rejects.toThrow("No symbol");
    expect(subscription.registered).toBe(false);
  });
});

describe("PathSubscription failures", () => {
  it("tells every sink when the open fails, with the ADS code", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    const first = new RecordingSink();
    const second = new RecordingSink();
    subscription.add(first);
    subscription.add(second);
    fake.rejectNext("subscribe", adsFailure(1796));

    await expect(subscription.register()).rejects.toThrow("ADS error 1796.");

    const expected = { op: "unreadable", path: speed, reason: subscribeFailedReason, adsError: 1796 };
    expect(first.failures).toEqual([expected]);
    expect(second.failures).toEqual([expected]);
  });

  it("leaves the code out when the failure has none", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, "MAIN.missing", cycleTimeMs);
    const sink = new RecordingSink();
    subscription.add(sink);

    await expect(subscription.register()).rejects.toThrow("No symbol");

    expect(sink.failures).toStrictEqual([{ op: "unreadable", path: "MAIN.missing", reason: subscribeFailedReason }]);
  });

  it("keeps the library's message from the client, with or without a code", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    const sink = new RecordingSink();
    subscription.add(sink);
    const message = "getSymbol(): Client is not connected. Use connect() to connect to the target first.";
    const reason = subscribeFailedReason;

    fake.rejectNext("subscribe", new Error(message));
    await expect(subscription.register()).rejects.toThrow(message);

    fake.rejectNext("subscribe", Object.assign(new Error(message), { adsError: { errorCode: 1808 } }));
    await expect(subscription.register()).rejects.toThrow(message);

    expect(sink.failures).toStrictEqual([
      { op: "unreadable", path: speed, reason },
      { op: "unreadable", path: speed, reason, adsError: 1808 },
    ]);
  });

  it("rejects without telling a sink while the target is known to be out of reach, and tells it on the next open in reach", async () => {
    const fake = await connectedFake();
    const reach = new ScriptedReach(false, true);
    const subscription = new PathSubscription(fake, speed, cycleTimeMs, 0, reach);
    const sink = new RecordingSink();
    subscription.add(sink);
    fake.rejectNext("subscribe", adsFailure(1796));

    await expect(subscription.register()).rejects.toThrow("ADS error 1796.");

    expect(sink.failures).toEqual([]);

    reach.connected = true;
    fake.rejectNext("subscribe", adsFailure(1796));
    await expect(subscription.register()).rejects.toThrow("ADS error 1796.");

    expect(sink.failures).toHaveLength(1);
  });

  it("rejects without telling a sink when the target stops answering before the connection reports it", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs, 0, new ScriptedReach(true, false));
    const sink = new RecordingSink();
    subscription.add(sink);
    fake.rejectNext("subscribe", new Error("Timed out."));

    await expect(subscription.register()).rejects.toThrow("Timed out.");

    expect(sink.failures).toEqual([]);
  });

  it("keeps a standing failure through an open that fails out of reach", async () => {
    const fake = await connectedFake();
    const reach = new ScriptedReach(true, true);
    const subscription = new PathSubscription(fake, speed, cycleTimeMs, 0, reach);
    const first = new RecordingSink();
    subscription.add(first);
    fake.rejectNext("subscribe", adsFailure(1808));
    await expect(subscription.register()).rejects.toThrow();

    reach.connected = false;
    fake.rejectNext("subscribe", new Error("Not connected."));
    await expect(subscription.register()).rejects.toThrow();
    const late = new RecordingSink();
    subscription.add(late);

    expect(first.failures).toHaveLength(1);
    expect(late.failures).toEqual(first.failures);
  });

  it("tells a sink that joins while the failure stands", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    subscription.add(new RecordingSink());
    fake.rejectNext("subscribe", adsFailure(1808));
    await expect(subscription.register()).rejects.toThrow();

    const late = new RecordingSink();
    subscription.add(late);

    expect(late.failures).toEqual([{ op: "unreadable", path: speed, reason: subscribeFailedReason, adsError: 1808 }]);
  });

  it("forgets the failure once an open succeeds", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    const first = new RecordingSink();
    subscription.add(first);
    fake.rejectNext("subscribe", adsFailure(1808));
    await expect(subscription.register()).rejects.toThrow();

    await subscription.register();
    const late = new RecordingSink();
    subscription.add(late);

    expect(first.failures).toHaveLength(1);
    expect(late.failures).toEqual([]);
  });

  it("tells every sink once when an open ends the failure", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    const first = new RecordingSink();
    const second = new RecordingSink();
    subscription.add(first);
    subscription.add(second);
    fake.rejectNext("subscribe", adsFailure(1808));
    await expect(subscription.register()).rejects.toThrow();

    await subscription.register();
    await subscription.register();

    const expected = [{ op: "readable", path: speed }];
    expect(first.recoveries).toEqual(expected);
    expect(second.recoveries).toEqual(expected);
  });

  it("tells a sink that joined during the open that ends the failure, after handing it the failure", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    subscription.add(new RecordingSink());
    fake.rejectNext("subscribe", adsFailure(1808));
    await expect(subscription.register()).rejects.toThrow();

    const opening = subscription.register();
    const late = new RecordingSink();
    subscription.add(late);
    await opening;

    expect(late.failures).toHaveLength(1);
    expect(late.recoveries).toEqual([{ op: "readable", path: speed }]);
  });

  it("says nothing of an open with no failure before it, or of one that failed out of reach", async () => {
    const fake = await connectedFake();
    const reach = new ScriptedReach(false, true);
    const subscription = new PathSubscription(fake, speed, cycleTimeMs, 0, reach);
    const sink = new RecordingSink();
    subscription.add(sink);

    await subscription.register();
    fake.rejectNext("subscribe", new Error("Not connected."));
    await expect(subscription.register()).rejects.toThrow();
    await subscription.register();

    expect(sink.recoveries).toEqual([]);
  });

  it("tells a failure once while the open keeps failing the same way", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    const sink = new RecordingSink();
    subscription.add(sink);
    fake.rejectNext("subscribe", adsFailure(1808));
    await expect(subscription.register()).rejects.toThrow();

    fake.rejectNext("subscribe", adsFailure(1808));
    await expect(subscription.register()).rejects.toThrow();

    expect(sink.failures).toHaveLength(1);
    expect(sink.recoveries).toEqual([]);
  });

  it("tells every sink once when its notification ends, and opens another on the next register", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    const sink = new RecordingSink();
    subscription.add(sink);
    await subscription.register();
    expect(subscription.needsRetry).toBe(false);

    fake.loseTarget(speed);

    expect(subscription.needsRetry).toBe(true);
    fake.rejectNext("subscribe", adsFailure(1796));
    await expect(subscription.register()).rejects.toThrow("1796");
    expect(sink.failures).toEqual([{ op: "unreadable", path: speed, reason: subscribeFailedReason, adsError: 1796 }]);

    await subscription.register();

    expect(subscription.needsRetry).toBe(false);
    expect(sink.recoveries).toEqual([{ op: "readable", path: speed }]);
    expect(fake.activeSubscriptions(speed)).toHaveLength(1);
  });

  it("needs no retry once released", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    fake.rejectNext("subscribe", adsFailure(1808));
    await expect(subscription.register()).rejects.toThrow();
    expect(subscription.needsRetry).toBe(true);

    await subscription.release();

    expect(subscription.needsRetry).toBe(false);
  });

  it("pushes the first value of a re-open though it equals the last, with the next seq", async () => {
    const fake = await connectedFake();
    const subscription = new PathSubscription(fake, speed, cycleTimeMs);
    const sink = new RecordingSink();
    subscription.add(sink);
    await subscription.register();
    await vi.waitFor(() => {
      expect(sink.updates).toHaveLength(1);
    });

    await subscription.register();

    await vi.waitFor(() => {
      expect(sink.updates).toEqual([
        { path: speed, seq: 1, value: 0 },
        { path: speed, seq: 2, value: 0 },
      ]);
    });
  });
});
