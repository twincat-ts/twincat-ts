import { observe } from "@twincat-ts/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WriteModel, WritePhase } from "@twincat-ts/react-ui";

import { RoundTripMeter, UNCONFIRMED_AFTER_MS } from "../round-trip-meter.ts";
import { FakeLiveNode } from "./fake-live-node.ts";

const writeOptions = { observe, unconfirmedAfterMs: UNCONFIRMED_AFTER_MS };

/** A watched node holding a current value, with a model over a meter on the faked clock. */
function setUp() {
  const meter = new RoundTripMeter({ now: () => Date.now() });
  const node = new FakeLiveNode<number>("MAIN.ints.s32");
  node.deliver(-1, Date.now());
  const model = new WriteModel(node, meter, writeOptions);
  const stopWatching = model.watch();
  return { meter, node, model, stopWatching };
}

describe("WriteModel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the path observed while watched", () => {
    const { node, stopWatching } = setUp();
    expect(node.observed).toBe(true);

    stopWatching();
    expect(node.observed).toBe(false);
  });

  it("refuses to write before it watches the path, sending nothing", async () => {
    const meter = new RoundTripMeter({ now: () => Date.now() });
    const node = new FakeLiveNode<number>("MAIN.ints.s32");
    node.deliver(-1, Date.now());
    const model = new WriteModel(node, meter, writeOptions);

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

  it("times the write to the next update", async () => {
    const { meter, node, model } = setUp();

    const done = model.write(305419896);
    expect(model.status.isWriting).toBe(true);

    await vi.advanceTimersByTimeAsync(0);
    expect(model.status.phase).toBe(WritePhase.idle);
    expect(node.writes).toEqual([305419896]);

    await vi.advanceTimersByTimeAsync(20);
    node.deliver(305419896, Date.now());
    await done;
    expect(meter.report.samples).toEqual([20]);
    expect(model.status.phase).toBe(WritePhase.idle);
  });

  it("reports a rejected write and drops its timing", async () => {
    const { meter, node, model } = setUp();
    node.failWith = new Error("ADS error 1793 (0x701), service not supported.");

    await model.write(7);

    expect(model.status.feedback).toBe("Failed: ADS error 1793 (0x701), service not supported.");
    await vi.advanceTimersByTimeAsync(UNCONFIRMED_AFTER_MS);
    expect(meter.report.unconfirmed).toBe(0);
    expect(meter.report.samples).toEqual([]);
  });

  it("counts nothing for a value the PLC already holds", async () => {
    const { meter, model } = setUp();

    await model.write(-1);
    await vi.advanceTimersByTimeAsync(UNCONFIRMED_AFTER_MS);

    expect(model.status.phase).toBe(WritePhase.idle);
    expect(meter.report.unconfirmed).toBe(0);
  });

  it("notes a write that no update confirms in time", async () => {
    const { meter, model } = setUp();

    const done = model.write(6);
    await vi.advanceTimersByTimeAsync(UNCONFIRMED_AFTER_MS);
    await done;

    expect(model.status.phase).toBe(WritePhase.unconfirmed);
    expect(meter.report.unconfirmed).toBe(1);
  });

  it("never counts a slow write as unconfirmed in flight, and confirms a value that lands before set() resolves", async () => {
    const { meter, node, model } = setUp();
    node.writeDelayMs = 1600;

    const done = model.write(5);
    await vi.advanceTimersByTimeAsync(1200);
    expect(model.status.isWriting).toBe(true);
    expect(meter.report.unconfirmed).toBe(0);

    node.deliver(5, Date.now());
    await vi.advanceTimersByTimeAsync(400 + UNCONFIRMED_AFTER_MS);
    await done;
    expect(meter.report.samples).toEqual([1200]);
    expect(meter.report.unconfirmed).toBe(0);
    expect(model.status.phase).toBe(WritePhase.idle);
  });

  it("notes a slow write as unconfirmed only 1000 ms after its set() resolves", async () => {
    const { meter, node, model } = setUp();
    node.writeDelayMs = 1600;

    const done = model.write(6);
    await vi.advanceTimersByTimeAsync(1600 + UNCONFIRMED_AFTER_MS - 1);
    expect(model.status.phase).toBe(WritePhase.idle);
    expect(meter.report.unconfirmed).toBe(0);

    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(model.status.phase).toBe(WritePhase.unconfirmed);
    expect(meter.report.unconfirmed).toBe(1);
  });

  it("clears a failure or note on dismiss", async () => {
    const { node, model } = setUp();
    node.failWith = new Error("timeout");
    await model.write(1);

    model.dismiss();

    expect(model.status.phase).toBe(WritePhase.idle);
  });

  it("keeps a newer write's state when an older one settles after it", async () => {
    const { node, model } = setUp();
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

    node.deliver(2, Date.now());
    await second;
    expect(node.writes).toEqual([1, 2]);
  });

  it("calls back on each new status while subscribed", async () => {
    const { node, model } = setUp();
    node.failWith = new Error("rejected");
    const onChange = vi.fn();
    const unsubscribe = model.subscribe(onChange);

    await model.write(1);

    expect(onChange).toHaveBeenCalledTimes(2);
    expect(model.readStatus()).toBe(model.status);
    unsubscribe();
  });
});
