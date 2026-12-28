import type { Client } from "@twincat-ts/ads-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolveConfig } from "../../config.ts";
import { createAdsClient } from "../ads-client-factory.ts";

/** A symbol present in every example PLC build. */
const symbolPath = "TestGlobals.TestStandardDatatypes.TestDINT";

/** [ms] How long one write may wait for its notification. */
const ECHO_TIMEOUT_MS = 2000;

const config = resolveConfig({
  target: { name: "PLC", amsNetId: "15.15.15.15.1.1", adsPort: 851 },
  transport: "mqtt",
  mqtt: { brokerUrl: "mqtt://127.0.0.1:1884", localAmsNetId: "192.168.1.100.1.20", localAdsPort: 32020 },
});

/** Write-to-notification latencies, sorted. */
interface EchoTimes {
  /** [ms] Latency of each write whose notification arrived, ascending. */
  readonly sorted: readonly number[];
  /** Writes whose notification never arrived. */
  readonly missed: number;
}

/** Writes `count` distinct values to `path` one at a time and times each until its on-change notification arrives. */
async function measureEchoes(client: Client, path: string, count: number): Promise<EchoTimes> {
  const before = await client.readRawByPath(path);
  let expected = Number.NaN;
  let arrive: () => void = () => undefined;
  const onData = (data: { value: number }): void => {
    if (data.value === expected) {
      arrive();
    }
  };
  const subscription = await client.subscribeValue<number>(path, onData, 10, true);

  const durations: number[] = [];
  try {
    for (let index = 1; index <= count; index++) {
      expected = 2_000_000 + index;
      const echo = new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          resolve(false);
        }, ECHO_TIMEOUT_MS);
        arrive = () => {
          clearTimeout(timer);
          resolve(true);
        };
      });
      const start = performance.now();
      await client.writeValue(path, expected);
      if (await echo) {
        durations.push(performance.now() - start);
      }
    }
  } finally {
    await subscription.unsubscribe();
    await client.writeRawByPath(path, before);
  }

  return { sorted: durations.toSorted((a, b) => a - b), missed: count - durations.length };
}

function percentile(sorted: readonly number[], fraction: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1);
  return sorted[index] ?? Number.NaN;
}

describe.skipIf(process.env.TWINCAT_TS_LIVE !== "1")("MqttTransport against the soft-PLC", () => {
  let client: Client;

  beforeAll(async () => {
    client = createAdsClient(config);
    await client.connect();
  }, 20_000);

  afterAll(async () => {
    await client.disconnect();
  });

  it("reads an example symbol over mqtt", async () => {
    const result = await client.readValue<number>(symbolPath);

    expect(Number.isInteger(result.value)).toBe(true);
  });

  it("logs write-to-notification latency over 100 writes", async () => {
    const { sorted, missed } = await measureEchoes(client, symbolPath, 100);

    const [p50, p95, max] = [percentile(sorted, 0.5), percentile(sorted, 0.95), sorted.at(-1) ?? Number.NaN];
    console.info(
      `Write-to-notification over mqtt: p50 ${p50.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, max ${max.toFixed(1)} ms, ${String(missed)} missed.`,
    );
  }, 60_000);
});
