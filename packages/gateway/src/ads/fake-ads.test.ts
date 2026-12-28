import { describe, expect, it } from "vitest";

import { DriftError } from "./drift-error.ts";
import { FakeAds } from "./fake-ads.ts";
import { PlcState, type PlcStateChange } from "./plc-state.ts";

const speed = "MAIN.fSpeed";
const motor = "GVL.aAxis[3].stStatus";

/** A connected fake holding `speed` and `motor`. */
async function connectedFake(): Promise<FakeAds> {
  const fake = new FakeAds();
  fake.define(speed, { typeName: "LREAL", byteSize: 8, value: 0 });
  fake.define(motor, { typeName: "ST_Status", byteSize: 4, value: { bReady: false, nCode: 0 } });
  await fake.connect();
  return fake;
}

describe("FakeAds connection", () => {
  it("starts disconnected in Run at symbol version 1", () => {
    const fake = new FakeAds();

    expect(fake.connected).toBe(false);
    expect(fake.plcState).toBe(PlcState.run);
    expect(fake.symbolVersion).toBe(1);
  });

  it("rejects every operation before connect", async () => {
    const fake = new FakeAds();
    fake.define(speed, { typeName: "LREAL", byteSize: 8, value: 0 });

    await expect(fake.read(speed)).rejects.toThrow("Not connected.");
    await expect(fake.write(speed, 1)).rejects.toThrow("Not connected.");
    await expect(fake.subscribe(speed, 10, () => undefined)).rejects.toThrow("Not connected.");
    await expect(fake.checkPaths([speed])).rejects.toThrow("Not connected.");
    await expect(fake.watchOnlineChanges(() => undefined)).rejects.toThrow("Not connected.");
  });

  it("refuses to connect while offline", async () => {
    const fake = new FakeAds({ plcState: PlcState.offline });

    await expect(fake.connect()).rejects.toThrow("offline");

    fake.setPlcState(PlcState.stop);

    await expect(fake.connect()).resolves.toEqual({ symbolVersion: 1, plcState: PlcState.stop });
  });

  it("closes every notification on disconnect", async () => {
    const fake = await connectedFake();
    await fake.subscribe(speed, 10, () => undefined);

    await fake.disconnect();

    expect(fake.connected).toBe(false);
    expect(fake.activeSubscriptions()).toEqual([]);
  });
});

describe("FakeAds values", () => {
  it("rejects a malformed path at define", () => {
    const fake = new FakeAds();

    expect(() => {
      fake.define("MAIN..x", { typeName: "INT", byteSize: 2, value: 0 });
    }).toThrow(SyntaxError);
  });

  it("notifies only the subscribers of the changed path", async () => {
    const fake = await connectedFake();
    const speeds: unknown[] = [];
    const statuses: unknown[] = [];
    await fake.subscribe(speed, 10, (value) => speeds.push(value));
    await fake.subscribe(motor, 10, (value) => statuses.push(value));

    fake.setValue(speed, 4.5);

    expect(speeds).toEqual([0, 4.5]);
    expect(statuses).toEqual([{ bReady: false, nCode: 0 }]);
  });

  it("hands out copies, so a caller cannot change the stored value", async () => {
    const fake = await connectedFake();

    const status = (await fake.read(motor)) as { bReady: boolean };
    status.bReady = true;

    expect(fake.valueAt(motor)).toEqual({ bReady: false, nCode: 0 });
  });

  it("logs accepted writes in order", async () => {
    const fake = await connectedFake();

    await fake.write(speed, 1);
    await fake.write(motor, { bReady: true, nCode: 2 });
    await expect(fake.write("MAIN.missing", 3)).rejects.toThrow();

    expect(fake.writes).toEqual([
      { path: speed, value: 1 },
      { path: motor, value: { bReady: true, nCode: 2 } },
    ]);
  });

  it("records the cycle time of each open notification", async () => {
    const fake = await connectedFake();

    const first = await fake.subscribe(speed, 10, () => undefined);
    await fake.subscribe(speed, 50, () => undefined);
    await fake.subscribe(motor, 10, () => undefined);

    expect(fake.activeSubscriptions(speed)).toEqual([
      { id: first.id, path: speed, cycleTimeMs: 10 },
      { id: first.id + 1, path: speed, cycleTimeMs: 50 },
    ]);
    expect(fake.activeSubscriptions()).toHaveLength(3);
  });

  it("skips the first value of a notification released before it arrives", async () => {
    const fake = await connectedFake();
    const values: unknown[] = [];

    const pending = fake.subscribe(speed, 10, (value) => values.push(value));
    fake.dropSubscriptions();
    await pending;

    expect(values).toEqual([]);
  });
});

describe("FakeAds PLC state", () => {
  it("reports each transition to listeners while connected", async () => {
    const fake = await connectedFake();
    const changes: PlcStateChange[] = [];
    fake.onPlcState((change) => changes.push(change));

    fake.setPlcState(PlcState.stop);
    fake.setPlcState(PlcState.stop);
    fake.setPlcState(PlcState.run);

    expect(changes.map((change) => [change.previous, change.current])).toEqual([
      [PlcState.run, PlcState.stop],
      [PlcState.stop, PlcState.run],
    ]);
  });

  it("keeps notifications open through Stop", async () => {
    const fake = await connectedFake();
    await fake.subscribe(speed, 10, () => undefined);

    fake.setPlcState(PlcState.stop);

    expect(fake.activeSubscriptions(speed)).toHaveLength(1);
  });

  it("drops the connection and every notification on going offline", async () => {
    const fake = await connectedFake();
    const changes: PlcStateChange[] = [];
    fake.onPlcState((change) => changes.push(change));
    await fake.subscribe(speed, 10, () => undefined);

    fake.setPlcState(PlcState.offline);

    expect(fake.connected).toBe(false);
    expect(fake.activeSubscriptions()).toEqual([]);
    expect(changes).toHaveLength(1);
  });

  it("stays silent about transitions while disconnected", () => {
    const fake = new FakeAds();
    const changes: PlcStateChange[] = [];
    fake.onPlcState((change) => changes.push(change));

    fake.setPlcState(PlcState.stop);

    expect(fake.plcState).toBe(PlcState.stop);
    expect(changes).toEqual([]);
  });
});

describe("FakeAds drift", () => {
  it("matches a path while its symbol keeps the type of its first define", async () => {
    const fake = await connectedFake();

    fake.define(motor, { typeName: "ST_Status", byteSize: 8, value: { bReady: false, nCode: 0 } });
    fake.remove(speed);

    await expect(fake.checkPaths([speed, motor, "MAIN.never"])).resolves.toEqual({
      matched: [],
      mismatched: [speed, motor, "MAIN.never"],
    });
  });

  it("mismatches every path of a changed type until it is restored", async () => {
    const fake = await connectedFake();

    fake.changeType("ST_Status");

    await expect(fake.checkPaths([speed, motor])).resolves.toEqual({ matched: [speed], mismatched: [motor] });

    fake.restoreType("ST_Status");

    await expect(fake.checkPaths([motor])).resolves.toEqual({ matched: [motor], mismatched: [] });
  });

  it("releases only a mismatched path's notifications and rejects its reads and writes", async () => {
    const fake = await connectedFake();
    await fake.subscribe(speed, 10, () => undefined);
    await fake.subscribe(motor, 10, () => undefined);
    fake.changeType("ST_Status");

    await fake.checkPaths([speed, motor]);

    expect(fake.activeSubscriptions().map(({ path }) => path)).toEqual([speed]);
    await expect(fake.read(motor)).rejects.toThrow(DriftError);
    await expect(fake.write(motor, { bReady: true, nCode: 1 })).rejects.toThrow(DriftError);
    await expect(fake.subscribe(motor, 10, () => undefined)).rejects.toThrow(DriftError);
  });

  it("keeps a first-use verdict until the next online change", async () => {
    const fake = await connectedFake();
    await fake.read(motor);
    fake.changeType("ST_Status");

    await expect(fake.read(motor)).resolves.toEqual({ bReady: false, nCode: 0 });

    fake.onlineChange();

    await expect(fake.read(motor)).rejects.toThrow(DriftError);
  });

  it("calls each online-change watch with the new count, and closes the watches on disconnect", async () => {
    const fake = await connectedFake();
    const counts: number[] = [];
    await fake.watchOnlineChanges((count) => counts.push(count));

    fake.onlineChange();
    fake.onlineChange();
    await fake.disconnect();
    fake.onlineChange();

    expect(counts).toEqual([1, 2]);
    expect(fake.onlineChangeWatchCount).toBe(0);
  });

  it("reports the symbol version set for the next connect", async () => {
    const fake = new FakeAds();

    fake.setSymbolVersion(2);

    await expect(fake.connect()).resolves.toEqual({ symbolVersion: 2, plcState: PlcState.run });
  });
});

describe("FakeAds scripted failures", () => {
  it("rejects only the next call of the named operation", async () => {
    const fake = await connectedFake();
    const failure = new Error("ADS error 1793.");

    fake.rejectNext("read", failure);

    await expect(fake.read(speed)).rejects.toBe(failure);
    await expect(fake.read(speed)).resolves.toBe(0);
  });

  it("can fail a connect", async () => {
    const fake = new FakeAds();
    fake.rejectNext("connect", new Error("Router unreachable."));

    await expect(fake.connect()).rejects.toThrow("Router unreachable.");

    expect(fake.connected).toBe(false);
  });
});
