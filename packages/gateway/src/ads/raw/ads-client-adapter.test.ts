import { LayoutKind } from "@twincat-ts/protocol";
import { describe, expect, it, vi } from "vitest";

import { PlcState, type PlcStateChange } from "../plc-state.ts";
import { AdsClientAdapter } from "./ads-client-adapter.ts";
import { FakeAdsClient, FakeAdsError } from "./fake-ads-client.ts";
import { exampleDataTypes } from "./fixtures/example-data-types.ts";

const HANDLE_GROUP = 0xf005;
const BIT_GROUP = 0x4041;
const STOP = 6;

/** A client holding a DINT, a BIT member and a library-typed axis. */
function exampleClient(): FakeAdsClient {
  const client = new FakeAdsClient();
  client.symbols.set("MAIN.i", { type: "DINT", size: 4, indexGroup: 0x4040, indexOffset: 100 });
  client.symbols.set("TestGlobals.TestBits.Bit9", { type: "BIT", size: 1, indexGroup: BIT_GROUP, indexOffset: 3135945 });
  client.symbols.set("MAIN.X.Axis", { type: "Tc2_MC2.AXIS_REF", size: 1136, indexGroup: 0x4040, indexOffset: 388720 });
  for (const declaration of exampleDataTypes) {
    client.declarations[declaration.name.toLowerCase()] = declaration;
  }

  return client;
}

/** Symbol lookups on a fake client that wait until the test releases them, counting how many wait at once. */
class HeldLookups {
  /** Path of each lookup the client received, oldest first. */
  readonly paths: string[] = [];
  /** Most lookups waiting at once. */
  peak = 0;
  readonly #waiting: (() => void)[] = [];

  constructor(client: FakeAdsClient) {
    const getSymbol = client.getSymbol.bind(client);
    vi.spyOn(client, "getSymbol").mockImplementation(async (path) => {
      this.paths.push(path);
      const released = new Promise<void>((resolve) => {
        this.#waiting.push(resolve);
      });
      this.peak = Math.max(this.peak, this.#waiting.length);
      await released;
      return getSymbol(path);
    });
  }

  /** Answers the oldest waiting lookup. */
  releaseNext(): void {
    this.#waiting.shift()?.();
  }

  /** Answers every lookup waiting now. */
  releaseAll(): void {
    for (const release of this.#waiting.splice(0)) {
      release();
    }
  }
}

/** Lets every queued promise callback run. */
async function flush(): Promise<void> {
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
}

/** A connected adapter over a fresh example client. */
async function connected(): Promise<{ adapter: AdsClientAdapter; client: FakeAdsClient }> {
  const client = exampleClient();
  const adapter = new AdsClientAdapter(client);
  await adapter.connect();
  return { adapter, client };
}

describe("AdsClientAdapter", () => {
  it("reports the symbol version and PLC state on connect", async () => {
    const client = exampleClient();
    client.symbolVersion = 23;
    client.adsState = STOP;

    const connection = await new AdsClientAdapter(client).connect();

    expect(connection).toEqual({ symbolVersion: 23, plcState: PlcState.stop });
  });

  it("closes the client when the target's state can't be read after connecting", async () => {
    const client = exampleClient();
    client.failures.set("readPlcSymbolVersion", new Error("timeout"));

    await expect(new AdsClientAdapter(client).connect()).rejects.toThrow("timeout");

    expect(client.disconnects).toBe(1);
  });

  it("connects again after a connect that failed because the PLC had no program", async () => {
    const client = exampleClient();
    client.failures.set("connect", new Error("connectToTarget(): Connection failed"));
    const adapter = new AdsClientAdapter(client);

    await expect(adapter.connect()).rejects.toThrow("Connection failed");
    await expect(adapter.connect()).resolves.toMatchObject({ plcState: PlcState.run });
  });

  it("reads and writes a path through one variable handle at 0xF005", async () => {
    const { adapter, client } = await connected();

    await adapter.write("MAIN.i", Uint8Array.of(7, 0, 0, 0));
    const read = await adapter.read("MAIN.i", 4);

    const [[path, handle] = ["", 0]] = client.createdHandles;
    expect(client.createdHandles).toHaveLength(1);
    expect(path).toBe("MAIN.i");
    expect(client.memory.get(`${String(HANDLE_GROUP)}:${String(handle)}`)).toEqual(Buffer.of(7, 0, 0, 0));
    expect(read).toEqual(Uint8Array.of(7, 0, 0, 0));
  });

  it("writes only the bytes of a view, not its whole buffer", async () => {
    const { adapter, client } = await connected();
    const backing = Uint8Array.of(9, 9, 1, 2, 3, 4, 9);

    await adapter.write("MAIN.i", backing.subarray(2, 6));

    expect([...client.memory.values()]).toEqual([Buffer.of(1, 2, 3, 4)]);
  });

  it("addresses a BIT path through its bit-addressed group and offset, without a handle", async () => {
    const { adapter, client } = await connected();

    await adapter.write("TestGlobals.TestBits.Bit9", Uint8Array.of(1));
    await adapter.subscribe("TestGlobals.TestBits.Bit9", 1, 10, () => undefined);

    expect(client.createdHandles).toEqual([]);
    expect(client.memory.get(`${String(BIT_GROUP)}:3135945`)).toEqual(Buffer.of(1));
    expect(client.notifications.get(1)?.settings.target).toEqual({
      indexGroup: BIT_GROUP,
      indexOffset: 3135945,
      size: 1,
    });
  });

  it("subscribes on change at the cycle time asked for and delivers raw bytes", async () => {
    const { adapter, client } = await connected();
    const received: Uint8Array[] = [];

    const subscription = await adapter.subscribe("MAIN.i", 4, 10, (data) => received.push(data));
    client.notifyAll(Buffer.of(3, 0, 0, 0));

    const [, handle] = client.createdHandles[0] ?? [];
    expect(subscription.path).toBe("MAIN.i");
    expect(client.notifications.get(1)?.settings).toMatchObject({
      target: { indexGroup: HANDLE_GROUP, indexOffset: handle, size: 4 },
      cycleTime: 10,
      sendOnChange: true,
    });
    expect(received).toEqual([Uint8Array.of(3, 0, 0, 0)]);
  });

  it("releases a notification once, and treats ADS 1812 as already released", async () => {
    const { adapter, client } = await connected();
    const first = await adapter.subscribe("MAIN.i", 4, 10, () => undefined);
    const second = await adapter.subscribe("MAIN.i", 4, 10, () => undefined);

    await adapter.unsubscribe(first);
    await adapter.unsubscribe(first);
    client.failures.set("unsubscribe", new FakeAdsError(1812));

    await expect(adapter.unsubscribe(second)).resolves.toBeUndefined();
    expect(client.unsubscribed).toEqual([1]);
  });

  it("passes on any other unsubscribe error", async () => {
    const { adapter, client } = await connected();
    const subscription = await adapter.subscribe("MAIN.i", 4, 10, () => undefined);
    client.failures.set("unsubscribe", new FakeAdsError(1793));

    await expect(adapter.unsubscribe(subscription)).rejects.toThrow("1793");
  });

  it("reports a path's type with its library namespace joined away", async () => {
    const { adapter, client } = await connected();

    await expect(adapter.symbolInfo("MAIN.X.Axis")).resolves.toEqual({ typeName: "AXIS_REF", byteSize: 1136 });
    await expect(adapter.symbolInfo("MAIN.missing")).resolves.toBeUndefined();

    client.failures.set("getSymbol", new FakeAdsError(1861));

    await expect(adapter.symbolInfo("MAIN.i")).rejects.toThrow("1861");
  });

  it("reads a fresh data-type upload for every layout", async () => {
    const { adapter, client } = await connected();

    const axis = await adapter.typeLayout("AXIS_REF");
    await adapter.typeLayout("AXIS_REF");

    expect(axis?.kind).toBe(LayoutKind.struct);
    expect(client.dataTypeReads).toEqual([false, false]);
  });

  it("reports Run and Stop transitions while connected", async () => {
    const { adapter, client } = await connected();
    const changes: PlcStateChange[] = [];
    adapter.onPlcState((change) => changes.push(change));

    client.changeRuntimeState(STOP);
    client.changeRuntimeState(STOP);
    client.changeRuntimeState(5);

    expect(changes.map(({ previous, current }) => [previous, current])).toEqual([
      [PlcState.run, PlcState.stop],
      [PlcState.stop, PlcState.run],
    ]);
  });

  it("drops every handle and notification when the connection is lost", async () => {
    const { adapter, client } = await connected();
    const changes: PlcStateChange[] = [];
    const received: Uint8Array[] = [];
    let losses = 0;
    adapter.onPlcState((change) => changes.push(change));
    adapter.onConnectionLost(() => {
      losses += 1;
    });
    const before = await adapter.subscribe("MAIN.i", 4, 10, (data) => received.push(data));
    const stale = client.notifications.get(1);

    client.loseConnection();
    stale?.settings.callback({ timestamp: new Date(0), value: Buffer.of(1, 0, 0, 0) });

    expect(losses).toBe(1);
    expect(changes.map(({ current }) => current)).toEqual([PlcState.offline]);
    expect(received).toEqual([]);

    await adapter.connect();
    await adapter.unsubscribe(before);
    await adapter.read("MAIN.i", 4);

    expect(client.unsubscribed).toEqual([]);
    expect(client.createdHandles.map(([path]) => path)).toEqual(["MAIN.i", "MAIN.i"]);
  });

  it("releases every handle on disconnect, treating ADS 1812 as released, and reports nothing", async () => {
    const { adapter, client } = await connected();
    const changes: PlcStateChange[] = [];
    adapter.onPlcState((change) => changes.push(change));
    await adapter.read("MAIN.i", 4);
    await adapter.read("MAIN.X.Axis", 1136);
    client.failures.set("deleteVariableHandle", new FakeAdsError(1812));

    await adapter.disconnect();

    expect(client.deletedHandles).toEqual([client.createdHandles[1]?.[1]]);
    expect(client.disconnects).toBe(1);
    expect(changes).toEqual([]);
  });

  it("removes every notification before it frees the handles on disconnect", async () => {
    const { adapter, client } = await connected();
    const steps: string[] = [];
    const unsubscribe = client.unsubscribe.bind(client);
    const deleteVariableHandle = client.deleteVariableHandle.bind(client);
    vi.spyOn(client, "unsubscribe").mockImplementation((notification) => {
      steps.push(`unsubscribe ${String(notification.notificationHandle)}`);
      return unsubscribe(notification);
    });
    vi.spyOn(client, "deleteVariableHandle").mockImplementation((handle) => {
      steps.push("deleteVariableHandle");
      return deleteVariableHandle(handle);
    });
    await adapter.subscribe("MAIN.i", 4, 10, () => undefined);
    await adapter.subscribe("MAIN.i", 4, 50, () => undefined);

    await adapter.disconnect();

    expect(steps).toEqual(["unsubscribe 1", "unsubscribe 2", "deleteVariableHandle"]);
    expect(client.disconnects).toBe(1);
  });

  it("keeps at most its limit of ADS requests in flight and starts the rest in order", async () => {
    const client = exampleClient();
    const adapter = new AdsClientAdapter(client, { maxRequestsInFlight: 2 });
    await adapter.connect();
    const lookups = new HeldLookups(client);

    const infos = ["MAIN.i", "MAIN.X.Axis", "MAIN.i", "MAIN.missing"].map((path) => adapter.symbolInfo(path));
    await flush();

    expect(lookups.paths).toEqual(["MAIN.i", "MAIN.X.Axis"]);

    lookups.releaseNext();
    await flush();

    expect(lookups.paths).toEqual(["MAIN.i", "MAIN.X.Axis", "MAIN.i"]);

    lookups.releaseAll();
    await flush();
    lookups.releaseAll();

    await expect(Promise.all(infos)).resolves.toHaveLength(4);
    expect(lookups.paths).toEqual(["MAIN.i", "MAIN.X.Axis", "MAIN.i", "MAIN.missing"]);
    expect(lookups.peak).toBe(2);
  });

  it("frees a request's slot when it fails", async () => {
    const client = exampleClient();
    const adapter = new AdsClientAdapter(client, { maxRequestsInFlight: 1 });
    await adapter.connect();
    client.failures.set("getSymbol", new FakeAdsError(1861));

    await expect(adapter.symbolInfo("MAIN.i")).rejects.toThrow("1861");
    await expect(adapter.symbolInfo("MAIN.i")).resolves.toEqual({ typeName: "DINT", byteSize: 4 });
  });

  it("queues every kind of request behind a full limit, and delivers notifications regardless", async () => {
    const client = exampleClient();
    const adapter = new AdsClientAdapter(client, { maxRequestsInFlight: 1 });
    await adapter.connect();
    const received: Uint8Array[] = [];
    await adapter.subscribe("MAIN.i", 4, 10, (data) => received.push(data));
    await adapter.read("TestGlobals.TestBits.Bit9", 1);
    const lookups = new HeldLookups(client);

    const holding = adapter.symbolInfo("MAIN.i");
    const queued = [
      adapter.read("MAIN.i", 4),
      adapter.write("TestGlobals.TestBits.Bit9", Uint8Array.of(1)),
      adapter.subscribe("MAIN.i", 4, 10, () => undefined),
      adapter.typeLayout("AXIS_REF"),
    ];
    await flush();
    client.notifyAll(Buffer.of(3, 0, 0, 0));

    expect(client.memory.size).toBe(0);
    expect(client.notifications.size).toBe(1);
    expect(client.dataTypeReads).toEqual([]);
    expect(received).toEqual([Uint8Array.of(3, 0, 0, 0)]);

    lookups.releaseAll();
    await holding;
    await Promise.all(queued);

    expect(client.memory.size).toBe(1);
    expect(client.notifications.size).toBe(2);
    expect(client.dataTypeReads).toEqual([false]);
  });

  it("connects only once every request queued on the connection before has settled", async () => {
    const client = exampleClient();
    const adapter = new AdsClientAdapter(client, { maxRequestsInFlight: 1 });
    await adapter.connect();
    const lookups = new HeldLookups(client);
    const infos = [adapter.symbolInfo("MAIN.i"), adapter.symbolInfo("MAIN.X.Axis")];
    await flush();

    await adapter.disconnect();
    const reconnecting = adapter.connect();
    await flush();

    expect(client.connects).toBe(1);

    lookups.releaseAll();
    await flush();
    lookups.releaseAll();
    await Promise.all(infos);
    await reconnecting;

    expect(client.connects).toBe(2);
  });

  it("stops reporting to a removed listener", async () => {
    const { adapter, client } = await connected();
    let losses = 0;
    const remove = adapter.onConnectionLost(() => {
      losses += 1;
    });

    remove();
    client.loseConnection();

    expect(losses).toBe(0);
  });
});
