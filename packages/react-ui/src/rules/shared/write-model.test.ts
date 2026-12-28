import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeLiveNode } from "../testing/fake-live-node.ts";
import { SLOW_AFTER_MS, type TimedWrite, WriteModel, WriteOutcome, type WriteTimer } from "./write-model.ts";
import { WritePhase } from "./write-status.ts";

/** A timer whose latest write the test ends by hand. */
class FakeTimer implements WriteTimer {
  readonly events: string[] = [];
  #end: (outcome: WriteOutcome) => void = () => undefined;

  /** Ends the latest timed write with `outcome`. */
  end(outcome: WriteOutcome): void {
    this.#end(outcome);
  }

  time(): TimedWrite {
    const { promise, resolve } = Promise.withResolvers<{ readonly outcome: WriteOutcome }>();
    this.#end = (outcome) => {
      resolve({ outcome });
    };
    return {
      markSent: () => this.events.push("sent"),
      cancel: () => {
        this.events.push("cancelled");
        resolve({ outcome: WriteOutcome.cancelled });
      },
      result: promise,
    };
  }
}

/** A watched node holding a current value, with a model over a fake timer. */
function setUp() {
  const timer = new FakeTimer();
  const node = new FakeLiveNode<number>("MAIN.ints.s32");
  node.deliver(-1, 0);
  const watching = { count: 0 };
  const observe = () => {
    watching.count += 1;
    return () => {
      watching.count -= 1;
    };
  };
  const model = new WriteModel(node, timer, { observe, unconfirmedAfterMs: 1000 });
  const stopWatching = model.watch();
  return { timer, node, watching, model, stopWatching };
}

describe("WriteModel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("holds the path through the app's tracking while watched", () => {
    const { watching, stopWatching } = setUp();
    expect(watching.count).toBe(1);

    stopWatching();
    expect(watching.count).toBe(0);
  });

  it("refuses to write once nothing watches the path, sending nothing", async () => {
    const { node, model, stopWatching } = setUp();
    stopWatching();

    await model.write(5);

    expect(model.ready).toBe(false);
    expect(node.writes).toEqual([]);
    expect(model.status.phase).toBe(WritePhase.failed);
  });

  it("refuses to write until a value arrives since the last subscribe", async () => {
    const { node, model } = setUp();
    node.resubscribe();

    await model.write(5);

    expect(model.ready).toBe(false);
    expect(node.writes).toEqual([]);
    expect(model.status.feedback).toBe("Failed: the row has no live value yet, so nothing was sent.");
  });

  it("shows the target only once a write is slow", async () => {
    const { node, model } = setUp();
    node.writeDelayMs = SLOW_AFTER_MS + 100;

    const done = model.write(5);
    await vi.advanceTimersByTimeAsync(SLOW_AFTER_MS - 1);
    expect(model.status.target).toBeUndefined();

    await vi.advanceTimersByTimeAsync(1);
    expect(model.status.isSlow).toBe(true);
    expect(model.status.target).toBe(5);

    await vi.advanceTimersByTimeAsync(100);
    expect(model.status.phase).toBe(WritePhase.idle);
    void done;
  });

  it("sends a value the PLC already holds, untimed and with nothing to report", async () => {
    const { timer, node, model } = setUp();

    await model.write(-1);

    expect(node.writes).toEqual([-1]);
    expect(timer.events).toEqual(["cancelled"]);
    expect(model.status.phase).toBe(WritePhase.idle);
  });

  it("never shows a fast write, and returns to idle once sent", async () => {
    const { timer, node, model } = setUp();

    const done = model.write(305419896);
    expect(model.status.isWriting).toBe(true);
    expect(model.status.isSlow).toBe(false);

    await vi.advanceTimersByTimeAsync(0);
    expect(model.status.phase).toBe(WritePhase.idle);
    expect(node.writes).toEqual([305419896]);
    expect(timer.events).toEqual(["sent"]);

    timer.end(WriteOutcome.confirmed);
    await done;
    expect(model.status.phase).toBe(WritePhase.idle);
  });

  it("reports a rejected write and cancels its timing", async () => {
    const { timer, node, model } = setUp();
    node.failWith = new Error("ADS error 1793 (0x701), service not supported.");

    await model.write(7);

    expect(model.status.feedback).toBe("Failed: ADS error 1793 (0x701), service not supported.");
    expect(timer.events).toEqual(["cancelled"]);
  });

  it("notes a write that no update confirms, stating the timer's wait", async () => {
    const { timer, model } = setUp();

    const done = model.write(6);
    await vi.advanceTimersByTimeAsync(0);
    timer.end(WriteOutcome.unconfirmed);
    await done;

    expect(model.status.phase).toBe(WritePhase.unconfirmed);
    expect(model.status.feedback).toBe("The PLC accepted the write, but the value didn't change within 1 s. The PLC program may be overwriting it.");
  });

  it("clears a failure or note on dismiss", async () => {
    const { node, model } = setUp();
    node.failWith = new Error("timeout");
    await model.write(1);

    model.dismiss();

    expect(model.status.phase).toBe(WritePhase.idle);
  });

  it("keeps a newer write's state when an older one settles after it", async () => {
    const { timer, node, model } = setUp();
    node.failWith = new Error("rejected");
    node.writeDelayMs = 50;
    const first = model.write(1);
    node.failWith = undefined;
    node.writeDelayMs = 0;

    const second = model.write(2);
    await vi.advanceTimersByTimeAsync(0);
    expect(model.status.phase).toBe(WritePhase.idle);

    await vi.advanceTimersByTimeAsync(50);
    await first;
    expect(model.status.feedback).toBeUndefined();

    timer.end(WriteOutcome.confirmed);
    await second;
    expect(node.writes).toEqual([1, 2]);
  });

  it("calls back on each new status while subscribed, and not on an unchanged one", async () => {
    const { node, model } = setUp();
    node.failWith = new Error("rejected");
    const onChange = vi.fn();
    const unsubscribe = model.subscribe(onChange);

    model.dismiss();
    await model.write(1);

    expect(onChange).toHaveBeenCalledTimes(2);
    expect(model.readStatus()).toBe(model.status);

    unsubscribe();
    model.dismiss();
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});
