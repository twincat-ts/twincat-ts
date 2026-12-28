import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeAds } from "../ads/fake-ads.ts";
import { SubscriptionRegistry } from "./subscription-registry.ts";
import { type FrameSender, ValueBatcher } from "./value-batcher.ts";

const speed = "MAIN.fSpeed";
const cell = "GVL.m[1,2].x";
const cycleTimeMs = 10;

/** A batcher whose frames land in `frames`. */
function recordingBatcher(): { batcher: ValueBatcher; frames: Parameters<FrameSender>[0][] } {
  const frames: Parameters<FrameSender>[0][] = [];
  const batcher = new ValueBatcher((message) => {
    frames.push(message);
  }, cycleTimeMs);
  return { batcher, frames };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ValueBatcher", () => {
  it("sends one frame holding every path updated in a cycle", () => {
    const { batcher, frames } = recordingBatcher();

    batcher.push({ path: speed, seq: 1, value: 0 });
    batcher.push({ path: cell, seq: 4, value: 2 });
    vi.advanceTimersByTime(cycleTimeMs - 1);
    expect(frames).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(frames).toEqual([
      {
        op: "values",
        updates: [
          { path: speed, seq: 1, value: 0 },
          { path: cell, seq: 4, value: 2 },
        ],
      },
    ]);
  });

  it("keeps only the latest update of a path within a cycle", () => {
    const { batcher, frames } = recordingBatcher();

    batcher.push({ path: speed, seq: 1, value: 0 });
    batcher.push({ path: speed, seq: 2, value: 5 });
    vi.advanceTimersByTime(cycleTimeMs);

    expect(frames).toEqual([{ op: "values", updates: [{ path: speed, seq: 2, value: 5 }] }]);
  });

  it("starts a new cycle with the first update after a frame", () => {
    const { batcher, frames } = recordingBatcher();
    batcher.push({ path: speed, seq: 1, value: 0 });
    vi.advanceTimersByTime(cycleTimeMs);

    vi.advanceTimersByTime(cycleTimeMs * 3);
    expect(frames).toHaveLength(1);

    batcher.push({ path: speed, seq: 2, value: 1 });
    vi.advanceTimersByTime(cycleTimeMs);
    expect(frames).toHaveLength(2);
  });

  it("sends at once on flush and nothing when empty", () => {
    const { batcher, frames } = recordingBatcher();
    batcher.flush();
    expect(frames).toEqual([]);

    batcher.push({ path: speed, seq: 1, value: 0 });
    batcher.flush();
    vi.advanceTimersByTime(cycleTimeMs);
    expect(frames).toHaveLength(1);
    expect(batcher.pendingCount).toBe(0);
  });

  it("drops gathered updates on dispose", () => {
    const { batcher, frames } = recordingBatcher();
    batcher.push({ path: speed, seq: 1, value: 0 });

    batcher.dispose();
    vi.advanceTimersByTime(cycleTimeMs);

    expect(frames).toEqual([]);
  });

  it("turns one notification cycle from FakeAds into one values frame", async () => {
    const fake = new FakeAds();
    fake.define(speed, { typeName: "LREAL", byteSize: 8, value: 0 });
    fake.define(cell, { typeName: "INT", byteSize: 2, value: 0 });
    await fake.connect();
    const registry = new SubscriptionRegistry(fake, cycleTimeMs);
    const { batcher, frames } = recordingBatcher();
    await registry.subscribe(batcher, [speed, cell]);
    vi.advanceTimersByTime(cycleTimeMs);

    fake.setValue(speed, 1);
    fake.setValue(cell, 7);
    fake.setValue(speed, 2);
    vi.advanceTimersByTime(cycleTimeMs);

    expect(frames).toEqual([
      {
        op: "values",
        updates: [
          { path: speed, seq: 1, value: 0 },
          { path: cell, seq: 1, value: 0 },
        ],
      },
      {
        op: "values",
        updates: [
          { path: speed, seq: 3, value: 2 },
          { path: cell, seq: 2, value: 7 },
        ],
      },
    ]);
  });

  it("sends an unreadable message at once, behind the gathered updates", () => {
    const { batcher, frames } = recordingBatcher();

    batcher.push({ path: speed, seq: 1, value: 0 });
    batcher.unreadable({ op: "unreadable", path: speed, reason: "Refused." });

    expect(frames).toEqual([
      { op: "values", updates: [{ path: speed, seq: 1, value: 0 }] },
      { op: "unreadable", path: speed, reason: "Refused." },
    ]);
    expect(batcher.pendingCount).toBe(0);
  });

  it("sends a readable message at once, behind the gathered updates", () => {
    const { batcher, frames } = recordingBatcher();

    batcher.push({ path: speed, seq: 1, value: 0 });
    batcher.readable({ op: "readable", path: speed });

    expect(frames).toEqual([
      { op: "values", updates: [{ path: speed, seq: 1, value: 0 }] },
      { op: "readable", path: speed },
    ]);
    expect(batcher.pendingCount).toBe(0);
  });

  it("sends a value equal to the last one in a later frame", () => {
    const { batcher, frames } = recordingBatcher();

    batcher.push({ path: speed, seq: 1, value: 5 });
    vi.advanceTimersByTime(cycleTimeMs);
    batcher.push({ path: speed, seq: 2, value: 5 });
    vi.advanceTimersByTime(cycleTimeMs);

    expect(frames).toEqual([
      { op: "values", updates: [{ path: speed, seq: 1, value: 5 }] },
      { op: "values", updates: [{ path: speed, seq: 2, value: 5 }] },
    ]);
  });
});
