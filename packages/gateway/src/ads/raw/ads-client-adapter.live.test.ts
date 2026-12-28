import { LayoutKind } from "@twincat-ts/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolveConfig } from "../../config.ts";
import { createAdsClient } from "../ads-client-factory.ts";
import { PlcState } from "../plc-state.ts";
import { AdsClientAdapter } from "./ads-client-adapter.ts";

/** [ms] How long a subscription may take to deliver its notifications. */
const NOTIFY_TIMEOUT_MS = 2000;

const config = resolveConfig({
  target: { name: "PLC", amsNetId: "15.15.15.15.1.1", adsPort: 851 },
  transport: "mqtt",
  mqtt: { brokerUrl: "mqtt://127.0.0.1:1884", localAmsNetId: "192.168.1.100.1.22", localAdsPort: 32022 },
});

/** The first `count` notifications on `path`, or a rejection after `NOTIFY_TIMEOUT_MS`. */
async function notifications(adapter: AdsClientAdapter, path: string, count: number): Promise<Uint8Array[]> {
  const received: Uint8Array[] = [];
  let done: () => void = () => undefined;
  const enough = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Only ${String(received.length)} notifications on ${path}.`));
    }, NOTIFY_TIMEOUT_MS);
    done = () => {
      clearTimeout(timer);
      resolve();
    };
  });
  const subscription = await adapter.subscribe(path, 4, config.cycleTimeMs, (data) => {
    received.push(data);
    if (received.length === count) {
      done();
    }
  });

  try {
    await enough;
  } finally {
    await adapter.unsubscribe(subscription);
  }

  return received;
}

function udint(data: Uint8Array): number {
  return new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0, true);
}

describe.skipIf(process.env.TWINCAT_TS_LIVE !== "1")("AdsClientAdapter against the soft-PLC", () => {
  const adapter = new AdsClientAdapter(createAdsClient(config));

  beforeAll(async () => {
    const connection = await adapter.connect();
    expect(connection.plcState).toBe(PlcState.run);
  }, 20_000);

  afterAll(async () => {
    await adapter.disconnect();
  });

  it("writes and reads raw bytes through a variable handle", async () => {
    const path = "TestGlobals.TestStandardDatatypes.TestDINT";
    const before = await adapter.read(path, 4);

    try {
      await adapter.write(path, Uint8Array.of(0x78, 0x56, 0x34, 0x12));

      await expect(adapter.read(path, 4)).resolves.toEqual(Uint8Array.of(0x78, 0x56, 0x34, 0x12));
    } finally {
      await adapter.write(path, before);
    }
  });

  it("subscribes on change and delivers each cycle's raw bytes", async () => {
    const received = await notifications(adapter, "MAIN.i", 3);

    const counts = received.map(udint);
    expect(counts[1]).toBeGreaterThan(counts[0] ?? Number.NaN);
    expect(received.every((data) => data.length === 4)).toBe(true);
  });

  it("writes one BIT without touching its neighbours", async () => {
    const bit8 = "TestGlobals.TestBits.Bit8";
    const bit9 = "TestGlobals.TestBits.Bit9";
    const before = [await adapter.read(bit8, 1), await adapter.read(bit9, 1)] as const;

    try {
      await adapter.write(bit8, Uint8Array.of(0));
      await adapter.write(bit9, Uint8Array.of(1));

      await expect(adapter.read(bit9, 1)).resolves.toEqual(Uint8Array.of(1));
      await expect(adapter.read(bit8, 1)).resolves.toEqual(Uint8Array.of(0));
    } finally {
      await adapter.write(bit8, before[0]);
      await adapter.write(bit9, before[1]);
    }
  });

  it("reads and subscribes through a REFERENCE TO as its target", async () => {
    await expect(adapter.symbolInfo("MAIN.CycleReference")).resolves.toEqual({ typeName: "UDINT", byteSize: 4 });

    const received = await notifications(adapter, "MAIN.CycleReference", 2);

    expect(udint(received[1] ?? new Uint8Array(4))).toBeGreaterThan(udint(received[0] ?? new Uint8Array(4)));
  });

  it("reports a library type under the .tmc's name, with its live layout", async () => {
    const symbol = await adapter.symbolInfo("MAIN.X.Axis");
    const layout = await adapter.typeLayout(symbol?.typeName ?? "");

    expect(symbol).toEqual({ typeName: "AXIS_REF", byteSize: 1136 });
    expect(layout).toMatchObject({ kind: LayoutKind.struct, bitSize: 9088 });
    expect(layout?.kind === LayoutKind.struct && layout.members[0]).toEqual({
      name: "PlcToNc",
      bitOffset: 64,
      bitSize: 1024,
      type: "PLCTONC_AXIS_REF",
    });
    await expect(adapter.symbolInfo("MAIN.NoSuchSymbol")).resolves.toBeUndefined();
  });
});
