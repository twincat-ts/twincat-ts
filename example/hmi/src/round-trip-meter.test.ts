import { observable, runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  RoundTripMeter,
  RoundTripOutcome,
  RoundTripReport,
  SAMPLE_WINDOW,
  type TimedNode,
  UNCONFIRMED_AFTER_MS,
} from "./round-trip-meter.ts";

/** A node whose updates the test delivers by hand. */
class FakeNode implements TimedNode {
  readonly path: string;
  readonly #update = observable.box<{ at: number } | undefined>(undefined, { deep: false });

  constructor(path: string) {
    this.path = path;
  }

  get lastUpdate(): { at: number } | undefined {
    return this.#update.get();
  }

  /** Delivers a new value of the path, as a notification would. */
  notify(): void {
    runInAction(() => {
      this.#update.set({ at: Date.now() });
    });
  }
}

/** [ms] A `set()` slower than the unconfirmed timeout. */
const slowWriteMs = 1600;

/** A meter on the faked clock, with one node to write. */
function setUp() {
  const meter = new RoundTripMeter({ now: () => Date.now() });
  const node = new FakeNode("MAIN.ints.s8");
  return { meter, node };
}

describe("RoundTripMeter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports no writes yet before the first write", () => {
    const { meter } = setUp();

    const report = meter.report;

    expect(report.figures).toBe("no writes yet");
    expect(report.context).toBe("Target < 150 ms");
    expect(report.last).toBeUndefined();
    expect(report.withinTarget).toBeUndefined();
  });

  it("times a write from the call to the first update of its path", async () => {
    const { meter, node } = setUp();

    const trip = meter.time(node);
    vi.advanceTimersByTime(23);
    node.notify();

    await expect(trip.result).resolves.toEqual({ outcome: RoundTripOutcome.confirmed, ms: 23 });
    expect(meter.report.samples).toEqual([23]);
    expect(meter.report.figures).toBe("last 23 ms · p50 23 · p95 23");
    expect(meter.report.context).toBe("Target < 150 ms · n = 1 · ✓ within");
  });

  it("counts a write with no update within 1000 ms of its set() resolving as unconfirmed and leaves it out of the statistics", async () => {
    const { meter, node } = setUp();

    const trip = meter.time(node);
    trip.markSent();
    vi.advanceTimersByTime(UNCONFIRMED_AFTER_MS);
    await expect(trip.result).resolves.toEqual({ outcome: RoundTripOutcome.unconfirmed });
    node.notify();

    expect(meter.report.samples).toEqual([]);
    expect(meter.report.unconfirmed).toBe(1);
    expect(meter.report.figures).toBe("no confirmed writes yet");
    expect(meter.report.context).toBe("Target < 150 ms · 1 unconfirmed");
  });

  it("drops a cancelled write without a sample", async () => {
    const { meter, node } = setUp();

    const trip = meter.time(node);
    trip.cancel();
    node.notify();
    vi.advanceTimersByTime(UNCONFIRMED_AFTER_MS);

    await expect(trip.result).resolves.toEqual({ outcome: RoundTripOutcome.cancelled });
    expect(meter.report).toBe(RoundTripReport.empty);
  });

  it("cancels a pending write when a newer write to the same path starts", async () => {
    const { meter, node } = setUp();

    const first = meter.time(node);
    vi.advanceTimersByTime(10);
    const second = meter.time(node);
    vi.advanceTimersByTime(5);
    node.notify();

    await expect(first.result).resolves.toEqual({ outcome: RoundTripOutcome.cancelled });
    await expect(second.result).resolves.toEqual({ outcome: RoundTripOutcome.confirmed, ms: 5 });
    expect(meter.report.samples).toEqual([5]);
  });

  it("times writes to different paths independently", async () => {
    const { meter, node } = setUp();
    const other = new FakeNode("MAIN.ints.s16");

    const trip = meter.time(node);
    const otherTrip = meter.time(other);
    vi.advanceTimersByTime(30);
    other.notify();
    vi.advanceTimersByTime(10);
    node.notify();

    await expect(otherTrip.result).resolves.toEqual({ outcome: RoundTripOutcome.confirmed, ms: 30 });
    await expect(trip.result).resolves.toEqual({ outcome: RoundTripOutcome.confirmed, ms: 40 });
  });

  it("never counts a write as unconfirmed while its set() is in flight", () => {
    const { meter, node } = setUp();
    const settled = vi.fn<() => void>();

    const trip = meter.time(node);
    void trip.result.then(settled);
    vi.advanceTimersByTime(slowWriteMs);

    expect(meter.report.unconfirmed).toBe(0);
    expect(settled).not.toHaveBeenCalled();
  });

  it("confirms a slow write whose value lands before its set() resolves", async () => {
    const { meter, node } = setUp();

    const trip = meter.time(node);
    vi.advanceTimersByTime(1200);
    node.notify();
    vi.advanceTimersByTime(slowWriteMs - 1200);
    trip.markSent();
    vi.advanceTimersByTime(UNCONFIRMED_AFTER_MS);

    await expect(trip.result).resolves.toEqual({ outcome: RoundTripOutcome.confirmed, ms: 1200 });
    expect(meter.report.samples).toEqual([1200]);
    expect(meter.report.unconfirmed).toBe(0);
  });

  it("confirms a slow write whose value lands after its set() resolves, timed from the call", async () => {
    const { meter, node } = setUp();

    const trip = meter.time(node);
    vi.advanceTimersByTime(slowWriteMs);
    trip.markSent();
    vi.advanceTimersByTime(30);
    node.notify();

    await expect(trip.result).resolves.toEqual({ outcome: RoundTripOutcome.confirmed, ms: slowWriteMs + 30 });
    expect(meter.report.unconfirmed).toBe(0);
  });

  it("counts a slow write as unconfirmed 1000 ms after its set() resolves with no value", async () => {
    const { meter, node } = setUp();

    const trip = meter.time(node);
    vi.advanceTimersByTime(slowWriteMs);
    trip.markSent();
    vi.advanceTimersByTime(UNCONFIRMED_AFTER_MS - 1);
    expect(meter.report.unconfirmed).toBe(0);

    vi.advanceTimersByTime(1);
    await expect(trip.result).resolves.toEqual({ outcome: RoundTripOutcome.unconfirmed });
    expect(meter.report.unconfirmed).toBe(1);
  });

  it("re-renders a subscriber on each new report", async () => {
    const { meter, node } = setUp();
    const onChange = vi.fn<() => void>();
    const unsubscribe = meter.subscribe(onChange);

    const trip = meter.time(node);
    node.notify();
    await trip.result;
    unsubscribe();
    meter.time(node);
    node.notify();

    expect(onChange).toHaveBeenCalledOnce();
    expect(meter.readReport()).toBe(meter.report);
  });
});

describe("RoundTripReport", () => {
  it("keeps the last 50 samples", () => {
    let report = RoundTripReport.empty;

    for (let ms = 1; ms <= SAMPLE_WINDOW + 10; ms += 1) {
      report = report.withSample(ms);
    }

    expect(report.samples).toHaveLength(SAMPLE_WINDOW);
    expect(report.samples[0]).toBe(11);
    expect(report.last).toBe(SAMPLE_WINDOW + 10);
  });

  it("takes p50 and p95 by nearest rank", () => {
    const samples = Array.from({ length: 20 }, (_, index) => (index + 1) * 10);

    const report = new RoundTripReport(samples.toReversed(), 0);

    expect(report.p50).toBe(100);
    expect(report.p95).toBe(190);
  });

  it("marks a p95 at or over 150 ms as over the target", () => {
    const report = new RoundTripReport([20, 150], 2);

    expect(report.withinTarget).toBe(false);
    expect(report.figures).toBe("last 150 ms · p50 20 · p95 150");
    expect(report.context).toBe("Target < 150 ms · n = 2 · ✗ over · 2 unconfirmed");
  });

  it("rounds the figures to whole milliseconds", () => {
    const report = new RoundTripReport([21.4, 22.6], 0);

    expect(report.figures).toBe("last 23 ms · p50 21 · p95 23");
  });
});
