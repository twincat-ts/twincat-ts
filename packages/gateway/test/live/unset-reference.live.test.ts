import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createAdsClient } from "../../src/ads/ads-client-factory.ts";
import { CodecAdsPort } from "../../src/ads/codec-ads-port.ts";
import { AdsClientAdapter } from "../../src/ads/raw/ads-client-adapter.ts";
import { AdsErrorCode } from "../../src/ads/raw/ads-error.ts";
import { Gateway } from "../../src/gateway.ts";
import { subscribeFailedReason } from "../../src/subscriptions/path-subscription.ts";
import { BenchClient, benchConfig, isLive } from "./bench.ts";
import { layout } from "./example-plc/layout.ts";
import { LiveClient, type ReceivedValue } from "./live-client.ts";
import { within } from "./within.ts";

/** [ms] The bound on how long a client may go without hearing about a path, over the bench broker. */
const ANSWER_TIMEOUT_MS = 5000;

/** [ms] How long the gateway may take to reach the PLC and report Run. */
const CONNECT_TIMEOUT_MS = 15_000;

/** [ms] Room for one test's answers, so a missing one fails with its name before the test times out. */
const TEST_TIMEOUT_MS = 6 * ANSWER_TIMEOUT_MS;

const parentPath = "TestGlobals.TestComponentF";
const referencePath = `${parentPath}.ReferenceToStruct`;
/** The PLC points the reference at `targetPath` while this is TRUE, and unsets it otherwise. */
const switchPath = "MAIN.SetReference";
const targetPath = "TestGlobals.TestComponentB";

const config = benchConfig(BenchClient.gateway);

/** Whether a value of the parent holds a value for its reference member. */
function holdsTarget(value: unknown): boolean {
  return typeof value === "object" && value !== null && Reflect.get(value, "ReferenceToStruct") !== undefined;
}

describe.skipIf(!isLive)("A REFERENCE TO that is unset, set and unset again on the example PLC", () => {
  const errors: unknown[] = [];
  const gateway = new Gateway({
    ads: new CodecAdsPort(new AdsClientAdapter(createAdsClient(config)), layout),
    config,
    listen: { port: 0 },
    onError: (error) => {
      errors.push(error);
    },
  });
  let client: LiveClient;

  /** Sets or unsets the reference in the PLC. */
  function setReference(isSet: boolean): Promise<void> {
    return within(client.write(switchPath, isSet), ANSWER_TIMEOUT_MS, `the write of ${switchPath}`);
  }

  /** The next value of `path` that `accepts` takes, past the ones received so far. */
  function nextValue(path: string, accepts: (value: unknown) => boolean): Promise<ReceivedValue> {
    const next = client.valueAfter(path, client.received(path).length, accepts);
    return within(next, ANSWER_TIMEOUT_MS, `a new value of ${path}`);
  }

  beforeAll(async () => {
    await gateway.start();
    client = await LiveClient.connect(gateway.port);
    await within(client.statusAfter(0, "run"), CONNECT_TIMEOUT_MS, "the PLC in Run");
    await setReference(false);
    client.subscribe([referencePath, parentPath]);
  }, 2 * CONNECT_TIMEOUT_MS);

  afterAll(async () => {
    try {
      await setReference(false);
      await client.close();
    } finally {
      await gateway.stop();
    }
  }, CONNECT_TIMEOUT_MS);

  it("answers the reference's own path with unreadable and ADS 1796, and no value", async () => {
    const heard = client.unreadableAfter(referencePath, 0);
    const message = await within(heard, ANSWER_TIMEOUT_MS, `the unreadable of ${referencePath}`);

    expect(message).toStrictEqual({
      op: "unreadable",
      path: referencePath,
      reason: subscribeFailedReason,
      adsError: AdsErrorCode.unsetReference,
    });
    expect(client.received(referencePath)).toEqual([]);
  }, TEST_TIMEOUT_MS);

  it("fires the parent with the member absent, and calls the parent readable", async () => {
    const first = client.valueAfter(parentPath, 0, () => true);
    const { value } = await within(first, ANSWER_TIMEOUT_MS, `the first value of ${parentPath}`);

    expect(value).toStrictEqual({ PointerToStruct: 0n });
    expect(client.unreadables(parentPath)).toEqual([]);
  }, TEST_TIMEOUT_MS);

  it.each(["first", "second"])("recovers both paths by itself the %s time the reference is set, and tells of each loss", async () => {
    const told = client.readables(referencePath).length;
    const lost = client.unreadables(referencePath).length;
    const target = await within(client.read(targetPath), ANSWER_TIMEOUT_MS, `the read of ${targetPath}`);

    const values = Promise.all([nextValue(referencePath, () => true), nextValue(parentPath, holdsTarget)]);
    const readable = client.readableAfter(referencePath, told);
    await setReference(true);
    const [own, parent] = await values;
    await within(readable, ANSWER_TIMEOUT_MS, `the readable of ${referencePath}`);

    expect(own.value).toEqual(target);
    expect(parent.value).toEqual({ PointerToStruct: 0n, ReferenceToStruct: target });

    const absent = nextValue(parentPath, (value) => !holdsTarget(value));
    const unreadable = client.unreadableAfter(referencePath, lost);
    await setReference(false);
    const message = await within(unreadable, ANSWER_TIMEOUT_MS, `the loss of ${referencePath}`);

    expect(message.adsError).toBe(AdsErrorCode.unsetReference);
    expect((await absent).value).toEqual({ PointerToStruct: 0n });
  }, TEST_TIMEOUT_MS);

  it("logs the one failed subscribe, and none of the tries after it", () => {
    expect(errors.map(String)).toEqual([`Error: Subscribing to "${referencePath}" failed.`]);
  });
});
