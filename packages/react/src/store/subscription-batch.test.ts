import { describe, expect, it } from "vitest";

import type { SubscriptionMessage } from "../transport/transport.ts";
import { SubscriptionBatch } from "./subscription-batch.ts";

class BatchHarness {
  readonly sent: SubscriptionMessage[] = [];
  readonly released: string[][] = [];
  readonly batch = new SubscriptionBatch(
    (message) => {
      this.sent.push(message);
    },
    (paths) => {
      this.released.push([...paths]);
    },
  );
}

async function nextTick(): Promise<void> {
  await Promise.resolve();
}

describe("SubscriptionBatch", () => {
  it("sends the subscribes of one tick as one message", async () => {
    const harness = new BatchHarness();

    harness.batch.subscribe("MAIN.a");
    harness.batch.subscribe("MAIN.b");
    expect(harness.sent).toEqual([]);

    await nextTick();
    expect(harness.sent).toEqual([{ op: "subscribe", paths: ["MAIN.a", "MAIN.b"] }]);
  });

  it("sends the unsubscribes of one tick as one message and reports them released", async () => {
    const harness = new BatchHarness();

    harness.batch.unsubscribe("MAIN.a");
    harness.batch.unsubscribe("MAIN.b");
    await nextTick();

    expect(harness.sent).toEqual([{ op: "unsubscribe", paths: ["MAIN.a", "MAIN.b"] }]);
    expect(harness.released).toEqual([["MAIN.a", "MAIN.b"]]);
  });

  it("sends nothing for a subscribe undone in the same tick", async () => {
    const harness = new BatchHarness();

    harness.batch.subscribe("MAIN.a");
    harness.batch.unsubscribe("MAIN.a");
    await nextTick();

    expect(harness.sent).toEqual([]);
  });

  it("sends nothing and releases nothing for an unsubscribe undone in the same tick", async () => {
    const harness = new BatchHarness();

    harness.batch.unsubscribe("MAIN.a");
    harness.batch.subscribe("MAIN.a");
    await nextTick();

    expect(harness.sent).toEqual([]);
    expect(harness.released).toEqual([]);
  });

  it("sends separate messages for separate ticks", async () => {
    const harness = new BatchHarness();

    harness.batch.subscribe("MAIN.a");
    await nextTick();

    harness.batch.subscribe("MAIN.b");
    await nextTick();

    expect(harness.sent).toEqual([
      { op: "subscribe", paths: ["MAIN.a"] },
      { op: "subscribe", paths: ["MAIN.b"] },
    ]);
  });
});
