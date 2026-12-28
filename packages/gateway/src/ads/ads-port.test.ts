import { formatPath } from "@twincat-ts/protocol";
import { describe, expect, expectTypeOf, it } from "vitest";

import type { AdsPort } from "./ads-port.ts";
import { FakeAds } from "./fake-ads.ts";

const speed = formatPath(["MAIN", "fSpeed"]);
const cell = formatPath(["GVL", "m", [1, -2], "x"]);

/** A connected port over a fake holding `speed` and `cell`. */
async function connectedPort(): Promise<AdsPort> {
  const fake = new FakeAds({ symbolVersion: 7 });
  fake.define(speed, { typeName: "LREAL", byteSize: 8, value: 1.5 });
  fake.define(cell, { typeName: "LINT", byteSize: 8, value: 3n });
  await fake.connect();
  return fake;
}

describe("AdsPort", () => {
  it("is implemented by FakeAds", () => {
    expectTypeOf<FakeAds>().toExtend<AdsPort>();
  });

  it("reports the symbol version and PLC state on connect", async () => {
    const port: AdsPort = new FakeAds({ symbolVersion: 7 });

    await expect(port.connect()).resolves.toEqual({ symbolVersion: 7, plcState: "run" });
  });

  it("reads back a written value at an exact path", async () => {
    const port = await connectedPort();

    await port.write(cell, 9n);

    await expect(port.read(cell)).resolves.toBe(9n);
  });

  it("rejects a read or write of an unknown path", async () => {
    const port = await connectedPort();

    await expect(port.read("MAIN.missing")).rejects.toThrow("MAIN.missing");
    await expect(port.write("MAIN.missing", 1)).rejects.toThrow("MAIN.missing");
  });

  it("delivers the current value first, then each change, until unsubscribed", async () => {
    const port = await connectedPort();
    const values: unknown[] = [];

    const handle = await port.subscribe(speed, 10, (value) => values.push(value));
    await port.write(speed, 2.5);
    await port.unsubscribe(handle);
    await port.write(speed, 3.5);

    expect(handle.path).toBe(speed);
    expect(values).toEqual([1.5, 2.5]);
  });

  it("resolves an unsubscribe of a released handle", async () => {
    const port = await connectedPort();
    const handle = await port.subscribe(speed, 10, () => undefined);

    await port.unsubscribe(handle);

    await expect(port.unsubscribe(handle)).resolves.toBeUndefined();
  });

  it("splits paths by whether they match the generated types", async () => {
    const port = await connectedPort();

    await expect(port.checkPaths([cell, "MAIN.missing"])).resolves.toEqual({ matched: [cell], mismatched: ["MAIN.missing"] });
  });

  it("stops calling an online-change listener once its watch is released", async () => {
    const fake = new FakeAds();
    const counts: number[] = [];
    await fake.connect();

    const watch = await fake.watchOnlineChanges((count) => counts.push(count));
    fake.onlineChange();
    await fake.unsubscribe(watch);
    fake.onlineChange();

    expect(counts).toEqual([1]);
  });
});
