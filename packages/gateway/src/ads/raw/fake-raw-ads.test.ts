import { LayoutKind } from "@twincat-ts/protocol";
import { describe, expect, it } from "vitest";

import { PlcState, type PlcStateChange } from "../plc-state.ts";
import { FakeRawAds } from "./fake-raw-ads.ts";

const counter = { typeName: "DINT", bytes: Uint8Array.of(1, 0, 0, 0) };

/** A connected fake holding `MAIN.i` as a DINT of 1. */
async function connected(): Promise<FakeRawAds> {
  const ads = new FakeRawAds({ symbolVersion: 7 });
  ads.define("MAIN.i", counter);
  await ads.connect();
  return ads;
}

describe("FakeRawAds", () => {
  it("reports the symbol version and PLC state on connect", async () => {
    const ads = new FakeRawAds({ symbolVersion: 7, plcState: PlcState.stop });

    await expect(ads.connect()).resolves.toEqual({ symbolVersion: 7, plcState: PlcState.stop });
    expect(ads.connected).toBe(true);
  });

  it("refuses to connect while offline", async () => {
    const ads = new FakeRawAds({ plcState: PlcState.offline });

    await expect(ads.connect()).rejects.toThrow("offline");
  });

  it("reads and writes raw bytes of exactly the symbol's size", async () => {
    const ads = await connected();

    await ads.write("MAIN.i", Uint8Array.of(2, 0, 0, 0));

    await expect(ads.read("MAIN.i", 4)).resolves.toEqual(Uint8Array.of(2, 0, 0, 0));
    expect(ads.writes).toEqual([{ path: "MAIN.i", data: Uint8Array.of(2, 0, 0, 0) }]);
    await expect(ads.read("MAIN.i", 2)).rejects.toThrow(RangeError);
    await expect(ads.write("MAIN.i", Uint8Array.of(1))).rejects.toThrow(RangeError);
  });

  it("rejects reads of unknown paths and calls while disconnected", async () => {
    const ads = await connected();

    await expect(ads.read("MAIN.missing", 4)).rejects.toThrow("No symbol");

    await ads.disconnect();

    await expect(ads.read("MAIN.i", 4)).rejects.toThrow("Not connected");
    await expect(ads.symbolInfo("MAIN.i")).rejects.toThrow("Not connected");
  });

  it("delivers the current bytes, then each change, until unsubscribed", async () => {
    const ads = await connected();
    const received: Uint8Array[] = [];

    const subscription = await ads.subscribe("MAIN.i", 4, 10, (data) => received.push(data));
    await Promise.resolve();
    ads.setBytes("MAIN.i", Uint8Array.of(5, 0, 0, 0));

    expect(received).toEqual([Uint8Array.of(1, 0, 0, 0), Uint8Array.of(5, 0, 0, 0)]);
    expect(ads.activeSubscriptions("MAIN.i")).toEqual([{ id: subscription.id, path: "MAIN.i", byteSize: 4, cycleTimeMs: 10 }]);

    await ads.unsubscribe(subscription);
    ads.setBytes("MAIN.i", Uint8Array.of(6, 0, 0, 0));

    expect(received).toHaveLength(2);
    expect(ads.activeSubscriptions()).toEqual([]);
  });

  it("keeps each path independent", async () => {
    const ads = await connected();
    ads.define("MAIN.st", { typeName: "ST_Pair", bytes: new Uint8Array(4) });
    ads.define("MAIN.st.x", { typeName: "INT", bytes: new Uint8Array(2) });

    await ads.write("MAIN.st.x", Uint8Array.of(9, 0));

    expect(ads.bytesAt("MAIN.st")).toEqual(new Uint8Array(4));
  });

  it("copies bytes in and out, so callers can't change the stored value", async () => {
    const ads = await connected();
    const data = Uint8Array.of(3, 0, 0, 0);

    await ads.write("MAIN.i", data);
    data[0] = 99;
    const read = await ads.read("MAIN.i", 4);
    read[0] = 98;

    expect(ads.bytesAt("MAIN.i")).toEqual(Uint8Array.of(3, 0, 0, 0));
  });

  it("reports symbol info and the layouts a test defines", async () => {
    const ads = await connected();
    const layout = { kind: LayoutKind.alias, bitSize: 32, baseType: "DINT" } as const;
    ads.defineLayout("T_Count", layout);

    await expect(ads.symbolInfo("MAIN.i")).resolves.toEqual({ typeName: "DINT", byteSize: 4 });
    await expect(ads.symbolInfo("MAIN.missing")).resolves.toBeUndefined();
    await expect(ads.typeLayout("T_Count")).resolves.toEqual(layout);

    ads.defineLayout("T_Count", undefined);

    await expect(ads.typeLayout("T_Count")).resolves.toBeUndefined();
  });

  it("reports Run and Stop transitions while connected", async () => {
    const ads = await connected();
    const changes: PlcStateChange[] = [];
    ads.onPlcState((change) => changes.push(change));

    ads.setPlcState(PlcState.stop);
    ads.setPlcState(PlcState.stop);
    ads.setPlcState(PlcState.run);

    expect(changes.map(({ previous, current }) => [previous, current])).toEqual([
      [PlcState.run, PlcState.stop],
      [PlcState.stop, PlcState.run],
    ]);
  });

  it("ends every notification on a dropped connection and reports the loss once", async () => {
    const ads = await connected();
    const changes: PlcStateChange[] = [];
    let losses = 0;
    ads.onPlcState((change) => changes.push(change));
    const removeLost = ads.onConnectionLost(() => {
      losses += 1;
    });
    const subscription = await ads.subscribe("MAIN.i", 4, 10, () => undefined);

    ads.dropConnection();
    ads.dropConnection();

    expect(ads.connected).toBe(false);
    expect(ads.activeSubscriptions()).toEqual([]);
    expect(losses).toBe(1);
    expect(changes.map(({ current }) => current)).toEqual([PlcState.offline]);
    await expect(ads.unsubscribe(subscription)).resolves.toBeUndefined();

    removeLost();
    await ads.connect();
    ads.dropConnection();

    expect(losses).toBe(1);
  });

  it("drops the connection when the PLC goes offline and connects again once it is back", async () => {
    const ads = await connected();
    let losses = 0;
    ads.onConnectionLost(() => {
      losses += 1;
    });

    ads.setPlcState(PlcState.offline);

    expect(losses).toBe(1);
    await expect(ads.connect()).rejects.toThrow("offline");

    ads.setSymbolVersion(8);
    ads.setPlcState(PlcState.run);

    await expect(ads.connect()).resolves.toEqual({ symbolVersion: 8, plcState: PlcState.run });
  });

  it("fails the next call of an operation on request", async () => {
    const ads = await connected();
    ads.rejectNext("read", new Error("ADS 1808"));

    await expect(ads.read("MAIN.i", 4)).rejects.toThrow("ADS 1808");
    await expect(ads.read("MAIN.i", 4)).resolves.toHaveLength(4);
  });

  it("rejects a malformed path on define", () => {
    const ads = new FakeRawAds();

    expect(() => {
      ads.define("MAIN..i", counter);
    }).toThrow();
  });
});
