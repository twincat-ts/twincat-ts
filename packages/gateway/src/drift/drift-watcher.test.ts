import { describe, expect, it, vi } from "vitest";

import { FakeAds } from "../ads/fake-ads.ts";
import { DriftWatcher } from "./drift-watcher.ts";

const speed = "MAIN.fSpeed";
const status = "GVL.stStatus";
const mode = "GVL.eMode";

/** A watcher over a connected fake holding three paths, with `speed` and `status` subscribed. */
async function watcherOver() {
  const fake = new FakeAds();
  fake.define(speed, { typeName: "LREAL", byteSize: 8, value: 0 });
  fake.define(status, { typeName: "ST_Status", byteSize: 4, value: { bReady: false } });
  fake.define(mode, { typeName: "E_Mode", byteSize: 2, value: 0 });
  await fake.connect();
  const subscribed = { paths: [speed, status], subscribedPaths: () => subscribed.paths };
  const onlineChanges: number[] = [];
  const errors: unknown[] = [];
  const watcher = new DriftWatcher(fake, subscribed, {
    onOnlineChange: () => onlineChanges.push(onlineChanges.length + 1),
    onError: (error) => errors.push(error),
  });
  return { fake, subscribed, watcher, onlineChanges, errors };
}

describe("DriftWatcher triggers", () => {
  it("opens the online-change notification on connect and checks every subscribed path", async () => {
    const { fake, watcher } = await watcherOver();
    fake.changeType("ST_Status");
    const checkPaths = vi.spyOn(fake, "checkPaths");

    await watcher.connected();

    expect(fake.onlineChangeWatchCount).toBe(1);
    expect(checkPaths.mock.calls).toEqual([[[speed, status]]]);
    expect(watcher.mismatched).toEqual([status]);
  });

  it("reports each increment of the online-change count", async () => {
    const { fake, watcher, onlineChanges } = await watcherOver();
    await watcher.connected();

    fake.onlineChange();
    fake.onlineChange();

    expect(onlineChanges).toEqual([1, 2]);
  });

  it("releases the previous connection's notification before opening a new one", async () => {
    const { fake, watcher } = await watcherOver();
    await watcher.connected();

    await watcher.connected();

    expect(fake.onlineChangeWatchCount).toBe(1);
  });

  it("reports a failed online-change notification and still checks", async () => {
    const { fake, watcher, errors } = await watcherOver();
    const failure = new Error("No such symbol.");
    fake.rejectNext("watchOnlineChanges", failure);
    fake.changeType("LREAL");

    await watcher.connected();

    expect(errors).toEqual([failure]);
    expect(watcher.mismatched).toEqual([speed]);
  });

  it("releases the notification on close, once", async () => {
    const { fake, watcher } = await watcherOver();
    await watcher.connected();
    const unsubscribe = vi.spyOn(fake, "unsubscribe");

    await watcher.close();
    await watcher.close();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(fake.onlineChangeWatchCount).toBe(0);
  });
});

describe("DriftWatcher mismatched paths", () => {
  it("replaces the list on a recheck and resolves with the paths that match again", async () => {
    const { fake, watcher } = await watcherOver();
    fake.changeType("ST_Status");
    await watcher.connected();

    fake.restoreType("ST_Status");
    fake.changeType("LREAL");
    fake.onlineChange();
    const rematched = await watcher.recheck();

    expect(rematched).toEqual([status]);
    expect(watcher.mismatched).toEqual([speed]);
  });

  it("adds a newly subscribed mismatched path and keeps the others", async () => {
    const { fake, subscribed, watcher } = await watcherOver();
    fake.changeType("ST_Status");
    await watcher.connected();
    fake.changeType("E_Mode");

    subscribed.paths = [speed, status, mode];
    const rematched = await watcher.check([mode]);

    expect(rematched).toEqual([]);
    expect(watcher.mismatched).toEqual([status, mode]);
  });

  it("forgets a mismatched path once nobody subscribes to it", async () => {
    const { fake, subscribed, watcher } = await watcherOver();
    fake.changeType("ST_Status");
    fake.changeType("LREAL");
    await watcher.connected();

    subscribed.paths = [speed];
    watcher.forgetReleased();

    expect(watcher.mismatched).toEqual([speed]);
  });

  it("leaves out a path whose last subscriber left while its check ran", async () => {
    const { fake, subscribed, watcher } = await watcherOver();
    fake.changeType("ST_Status");

    const checking = watcher.check([status]);
    subscribed.paths = [speed];
    await checking;

    expect(watcher.mismatched).toEqual([]);
  });

  it("checks nothing while no path is subscribed", async () => {
    const { fake, subscribed, watcher } = await watcherOver();
    subscribed.paths = [];
    const checkPaths = vi.spyOn(fake, "checkPaths");

    await expect(watcher.recheck()).resolves.toEqual([]);
    expect(checkPaths).not.toHaveBeenCalled();
  });
});
