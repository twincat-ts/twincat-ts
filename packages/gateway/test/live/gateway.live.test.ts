import { isDeepStrictEqual } from "node:util";

import { decode, encode } from "@twincat-ts/protocol";
import { afterAll, beforeAll, describe, expect, it, vi, type MockSettledResult } from "vitest";

import { createAdsClient } from "../../src/ads/ads-client-factory.ts";
import { CodecAdsPort } from "../../src/ads/codec-ads-port.ts";
import { AdsClientAdapter } from "../../src/ads/raw/ads-client-adapter.ts";
import { AdsErrorCode, adsErrorCode } from "../../src/ads/raw/ads-error.ts";
import { isUnsetReference } from "../../src/ads/reference-members.ts";
import { CodecError } from "../../src/codec/base-coders.ts";
import { LayoutTable } from "../../src/codec/layout-table.ts";
import { ValueCodec } from "../../src/codec/value-codec.ts";
import { Gateway } from "../../src/gateway.ts";
import { subscribeFailedReason } from "../../src/subscriptions/path-subscription.ts";
import { BenchClient, benchConfig, isLive } from "./bench.ts";
import { LiveClient, type ReceivedValue } from "./live-client.ts";
import { PlcControl } from "./plc-control.ts";
import { changingPaths, functionBlockPaths, exampleRootPaths, writePaths } from "./example-cases.ts";
import { layout } from "./example-plc/layout.ts";
import { ValuePerturber } from "./value-perturber.ts";
import { within } from "./within.ts";

/** [ms] How long one notification, answer or status may take over the bench broker. */
const ANSWER_TIMEOUT_MS = 5000;

/** [ms] How long the PLC may take to change between Stop and Run. */
const PLC_STATE_TIMEOUT_MS = 15_000;

/** [ms] How long a first open may take to fail and pass the reach check, with the drift check ahead of it. */
const FAILED_OPEN_TIMEOUT_MS = 15_000;

/** A path whose open always fails, because its `REFERENCE TO` is unset; only the Stop test subscribes it. */
const unsetReferencePath = "TestGlobals.TestComponentF.ReferenceToStruct";

const config = benchConfig(BenchClient.gateway);
const codec = new ValueCodec(new LayoutTable(layout));
const perturber = new ValuePerturber(layout);

/** `value` as a `values` frame carries it to a browser, with `undefined` members left out. */
function asSent(value: unknown): unknown {
  const frame = encode({ op: "values", updates: [{ path: "", seq: 0, value }] });
  const sent = decode(frame) as { updates: [{ value: unknown }] };
  return sent.updates[0].value;
}

/** The value the PLC holds at `path` once `written` is written there, as the gateway sends it. */
function stored(path: string, written: unknown): unknown {
  const encoded = codec.encode(path, written);
  return encoded.path === path ? asSent(codec.decode(path, encoded.bytes)) : asSent(written);
}

/** The `CodecError` the codec throws for a write of `value` to `path`; throws when the codec accepts it. */
function codecError(path: string, value: unknown): CodecError {
  try {
    codec.encode(path, value);
  } catch (error) {
    if (error instanceof CodecError) {
      return error;
    }

    throw error;
  }

  throw new Error(`The codec accepts a write of ${path}.`);
}

/** True when every update of `path` carries a higher `seq` than the one before. */
function seqIncreases(updates: readonly ReceivedValue[]): boolean {
  return updates.every((update, index) => index === 0 || update.seq > (updates[index - 1]?.seq ?? Infinity));
}

/** How each call of a spied port method settled: its result type, or the ADS code or error it rejected with. */
function outcomes(results: readonly MockSettledResult<unknown>[]): unknown[] {
  return results.map((result) => {
    if (result.type !== "rejected") {
      return result.type;
    }

    return adsErrorCode(result.value) ?? String(result.value);
  });
}

/** True for the logged failure of an open on the unset reference, the one failure this file causes on purpose. */
function isUnsetReferenceFailure(error: unknown): boolean {
  return error instanceof Error && error.message.includes(`"${unsetReferencePath}"`) && isUnsetReference(error.cause);
}

describe.skipIf(!isLive)("Gateway over CodecAdsPort and AdsClientAdapter against the example PLC", () => {
  const errors: unknown[] = [];
  const plc = new PlcControl();
  const ads = new CodecAdsPort(new AdsClientAdapter(createAdsClient(config)), layout);
  const gateway = new Gateway({
    ads,
    config,
    listen: { port: 0 },
    onError: (error) => {
      errors.push(error);
    },
  });
  let client: LiveClient;

  /** The latest update of `path`, waiting for the first one. */
  async function latest(path: string): Promise<ReceivedValue> {
    await within(client.valueAfter(path, 0, () => true), ANSWER_TIMEOUT_MS, `the first value of ${path}`);
    const updates = client.received(path);
    return updates[updates.length - 1] ?? { seq: 0, value: undefined };
  }

  /** Writes `value` to `path` and waits for a notification that carries `expected`. */
  async function writeAndSee(path: string, value: unknown, expected: unknown): Promise<void> {
    const skip = client.received(path).length;
    await within(client.write(path, value), ANSWER_TIMEOUT_MS, `the write of ${path}`);
    const seen = client.valueAfter(path, skip, (received) => isDeepStrictEqual(received, expected));
    await within(seen, ANSWER_TIMEOUT_MS, `the written value of ${path} in a notification`);
  }

  /** Subscribes the unset reference and gathers what the client heard and what the port did, so one failed run shows all of it. */
  async function openUnsetReference(): Promise<unknown> {
    const opens = vi.spyOn(ads, "subscribe");
    const probes = vi.spyOn(ads, "watchOnlineChanges");
    const closes = vi.spyOn(ads, "unsubscribe");
    const logged = errors.length;
    try {
      client.subscribe([unsetReferencePath]);
      const heard = within(client.unreadableAfter(unsetReferencePath, 0), FAILED_OPEN_TIMEOUT_MS, "the unreadable of the unset reference");
      const unreadable = await heard.catch(String);

      return {
        plc: client.statuses.at(-1)?.plc,
        unreadable,
        openedPaths: opens.mock.calls.map(([path]) => path),
        opens: outcomes(opens.mock.settledResults),
        probes: outcomes(probes.mock.settledResults),
        closes: outcomes(closes.mock.settledResults),
        logged: errors.slice(logged).map(String),
      };
    } finally {
      vi.restoreAllMocks();
    }
  }

  beforeAll(async () => {
    await gateway.start();
    client = await LiveClient.connect(gateway.port);
    await within(client.statusAfter(0, "run"), PLC_STATE_TIMEOUT_MS, "the PLC in Run");
  }, PLC_STATE_TIMEOUT_MS + ANSWER_TIMEOUT_MS);

  afterAll(async () => {
    try {
      // The Stop test's own restart can fail or be outrun by its timeout, and the bench must not stay in Stop.
      await plc.ensureRunning();
    } finally {
      await client.close();
      await gateway.stop();
      await plc.close();
    }
  }, PLC_STATE_TIMEOUT_MS);

  it("greets the client with the target name", async () => {
    const hello = await within(client.hello(), ANSWER_TIMEOUT_MS, "hello");

    expect(hello).toMatchObject({ op: "hello", target: "PLC", typesHash: "" });
  });

  it("subscribes to every example symbol, each update with a higher seq", async () => {
    client.subscribe(exampleRootPaths);
    const firsts = exampleRootPaths.map((path) => latest(path));
    await Promise.all(firsts);
    await within(client.valueAfter("MAIN.i", 2, () => true), ANSWER_TIMEOUT_MS, "three values of MAIN.i");

    const counts = client.received("MAIN.i").map((update) => Number(update.value));
    expect(counts[2]).toBeGreaterThan(counts[0] ?? Infinity);
    for (const path of exampleRootPaths) {
      expect(seqIncreases(client.received(path)), path).toBe(true);
    }
  }, 30_000);

  it("reads every example symbol as its notification carries it", async () => {
    for (const path of exampleRootPaths) {
      const read = await within(client.read(path), ANSWER_TIMEOUT_MS, `the read of ${path}`);
      if (changingPaths.has(path)) {
        expect(read, path).toBeDefined();
        continue;
      }

      const notified = await latest(path);
      expect(read, path).toEqual(notified.value);
    }
  }, 60_000);

  it.each(writePaths)("writes %s and the notification carries the written value", async (path) => {
    client.subscribe([path]);
    const original = (await latest(path)).value;
    const written = perturber.changed(path, original);
    const expected = stored(path, written);
    expect(expected).not.toEqual(original);

    try {
      await writeAndSee(path, written, expected);
    } finally {
      await writeAndSee(path, original, original);
    }
  }, 30_000);

  it.each(functionBlockPaths)("rejects a whole write of the function block %s with a CodecError", async (path) => {
    const value = await within(client.read(path), ANSWER_TIMEOUT_MS, `the read of ${path}`);
    const expected = codecError(path, value);
    const write = within(client.write(path, value), ANSWER_TIMEOUT_MS, `the write of ${path}`);

    await expect(write).rejects.toThrow(expected.message);
  });

  it("reports Stop then Run, and the subscriptions resume without resubscribing", async () => {
    const statusCount = client.statuses.length;
    const before = await latest("MAIN.i");

    // A failure already recorded would replay with no open, so this fails before the PLC stops for nothing.
    expect(client.unreadables(unsetReferencePath)).toEqual([]);

    let stopped = statusCount;
    let open: unknown;
    try {
      await plc.stop();
      await within(client.statusAfter(statusCount, "stop"), PLC_STATE_TIMEOUT_MS, "the PLC in Stop");
      stopped = client.statuses.length;
      open = await openUnsetReference();
    } finally {
      await plc.start();
    }

    // Soft, so a failed open still leaves the return to Run checked below.
    expect.soft(open).toStrictEqual({
      plc: "stop",
      unreadable: { op: "unreadable", path: unsetReferencePath, reason: subscribeFailedReason, adsError: AdsErrorCode.unsetReference },
      openedPaths: [unsetReferencePath],
      opens: [AdsErrorCode.unsetReference],
      probes: ["fulfilled"],
      closes: ["fulfilled"],
      logged: [`Error: Subscribing to "${unsetReferencePath}" failed.`],
    });

    await within(client.statusAfter(stopped, "run"), PLC_STATE_TIMEOUT_MS, "the PLC back in Run");
    const resumed = client.valueAfter("MAIN.i", client.received("MAIN.i").length, () => true);
    const after = await within(resumed, ANSWER_TIMEOUT_MS, "MAIN.i after Run");

    expect(after.seq).toBeGreaterThan(before.seq);
    expect(Number(after.value)).toBeGreaterThan(Number(before.value));
    expect(seqIncreases(client.received("MAIN.i"))).toBe(true);

    const original = (await latest("TestGlobals.lastUpdate")).value;
    const written = perturber.changed("TestGlobals.lastUpdate", original);
    try {
      await writeAndSee("TestGlobals.lastUpdate", written, written);
    } finally {
      await writeAndSee("TestGlobals.lastUpdate", original, original);
    }
  }, 2 * PLC_STATE_TIMEOUT_MS + FAILED_OPEN_TIMEOUT_MS + 7 * ANSWER_TIMEOUT_MS);

  it("reports no gateway errors but the unset reference's failed opens", () => {
    expect(errors.filter((error) => !isUnsetReferenceFailure(error))).toEqual([]);
  });
});
