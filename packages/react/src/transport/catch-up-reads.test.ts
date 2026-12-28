import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CatchUpReads } from "./catch-up-reads.ts";

const speed = "MAIN.fSpeed";

/** One read the test answers by hand. */
type PendingRead = PromiseWithResolvers<unknown>;

/** `CatchUpReads` over reads the test settles, recording every delivery as `path=value`. */
function setup() {
  const reads: PendingRead[] = [];
  const delivered: string[] = [];
  const catchUps = new CatchUpReads({
    read: () => {
      const pending = Promise.withResolvers<unknown>();
      reads.push(pending);
      return pending.promise;
    },
    deliver: (path, value) => {
      delivered.push(`${path}=${String(value)}`);
    },
  });
  return { catchUps, reads, delivered };
}

/** Rejects the latest read and lets the rejection run. */
async function rejectLatest(reads: PendingRead[]): Promise<void> {
  reads.at(-1)?.reject(new Error("Timed out."));
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("CatchUpReads", () => {
  it("delivers the answer once", async () => {
    const { catchUps, reads, delivered } = setup();

    catchUps.start(speed);
    reads[0]?.resolve(3);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(delivered).toEqual([`${speed}=3`]);
    expect(reads).toHaveLength(1);
  });

  it("drops the answer of an earlier read of the same path", async () => {
    const { catchUps, reads, delivered } = setup();
    catchUps.start(speed);
    catchUps.start(speed);

    reads[1]?.resolve(2);
    reads[0]?.resolve(1);
    await vi.advanceTimersByTimeAsync(0);

    expect(delivered).toEqual([`${speed}=2`]);
  });

  it("does not make a plain read again when it is rejected", async () => {
    const { catchUps, reads } = setup();
    catchUps.start(speed);

    await rejectLatest(reads);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(reads).toHaveLength(1);
  });

  it("makes a retrying read again, waiting longer after each rejection, until it is answered", async () => {
    const { catchUps, reads, delivered } = setup();
    catchUps.startRetrying(speed);

    await rejectLatest(reads);
    await vi.advanceTimersByTimeAsync(999);
    expect(reads).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(reads).toHaveLength(2);

    await rejectLatest(reads);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(reads).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(1);
    reads[2]?.resolve(7);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(reads).toHaveLength(3);
    expect(delivered).toEqual([`${speed}=7`]);
  });

  it("stops trying again once settled, and still takes the answer in flight", async () => {
    const { catchUps, reads, delivered } = setup();
    catchUps.startRetrying(speed);
    await rejectLatest(reads);

    catchUps.settle(speed);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reads).toHaveLength(1);

    catchUps.startRetrying(speed);
    catchUps.settle(speed);
    reads[1]?.resolve(5);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(reads).toHaveLength(2);
    expect(delivered).toEqual([`${speed}=5`]);
  });

  it("drops the answer in flight and every wait on cancel", async () => {
    const { catchUps, reads, delivered } = setup();
    catchUps.start(speed);
    catchUps.startRetrying("MAIN.other");
    await rejectLatest(reads);

    catchUps.cancelAll();
    reads[0]?.resolve(1);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(reads).toHaveLength(2);
    expect(delivered).toEqual([]);
  });
});
