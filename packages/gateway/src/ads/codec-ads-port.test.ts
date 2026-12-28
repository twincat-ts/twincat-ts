import { LayoutKind, type ProgramLayout, type StructLayout, TypeHasher, type UnreadableMessage } from "@twincat-ts/protocol";
import { describe, expect, it, vi } from "vitest";

import { CodecError } from "../codec/base-coders.ts";
import { examplePlcLayout } from "../codec/example-plc-layout.ts";
import { PathSubscription, subscribeFailedReason } from "../subscriptions/path-subscription.ts";
import { onlineChangeCountPath } from "./ads-port.ts";
import { CodecAdsPort } from "./codec-ads-port.ts";
import { DriftError } from "./drift-error.ts";
import { PlcState, type PlcStateChange } from "./plc-state.ts";
import { adsErrorCode } from "./raw/ads-error.ts";
import { FakeAdsError } from "./raw/fake-ads-client.ts";
import { FakeRawAds } from "./raw/fake-raw-ads.ts";

const parentPath = "TestGlobals.TestComponentF";
const referencePath = "TestGlobals.TestComponentF.ReferenceToStruct";

/** `ST_ComponentA` with its `REAL` moved, as an online change could leave it. */
const changedComponentA: StructLayout = {
  kind: LayoutKind.struct,
  bitSize: 96,
  members: [
    { name: "TestBOOL", bitOffset: 0, bitSize: 8, type: "BOOL" },
    { name: "TestREAL", bitOffset: 64, bitSize: 32, type: "REAL" },
  ],
};

/** `program` with each type's hash computed as codegen computes it. */
function hashed(program: ProgramLayout): ProgramLayout {
  const hasher = new TypeHasher(program.types);
  const entries = Object.entries(program.types).map(([name, entry]) => [name, { ...entry, hash: hasher.hash(name) }]);
  return { ...program, types: Object.fromEntries(entries) as ProgramLayout["types"] };
}

const layout = hashed(examplePlcLayout);

/** `size` zero bytes, filled in by `fill` through a view. */
function bytes(size: number, fill: (view: DataView) => void = () => undefined): Uint8Array {
  const buffer = new Uint8Array(size);
  fill(new DataView(buffer.buffer));
  return buffer;
}

/** The 8 bytes of an `ST_ComponentA`. */
function componentA(flag: boolean, real: number): Uint8Array {
  return bytes(8, (view) => {
    view.setUint8(0, flag ? 1 : 0);
    view.setFloat32(4, real, true);
  });
}

/** The 16 bytes of an `ST_ComponentB` with `bActive` set and the given speed. */
function componentB(speed: number): Uint8Array {
  return bytes(16, (view) => {
    view.setUint8(0, 1);
    view.setFloat32(12, speed, true);
  });
}

/** `ST_ComponentB` as the codec decodes `componentB(speed)`. */
function componentBValue(speed: number): unknown {
  return { bActive: true, stSub: { TestBOOL: false, TestREAL: 0 }, fActualSpeed: speed };
}

/** The 16 bytes of an `ST_ComponentF` whose pointer holds `address`. */
function componentF(address: bigint): Uint8Array {
  return bytes(16, (view) => {
    view.setBigUint64(0, address, true);
    view.setBigUint64(8, 0x2000n, true);
  });
}

/** A connected port over a fake holding a few example symbols, the online-change count and every example layout. */
async function connected(): Promise<{ raw: FakeRawAds; port: CodecAdsPort }> {
  const raw = new FakeRawAds();
  for (const [name, entry] of Object.entries(layout.types)) {
    raw.defineLayout(name, entry);
  }

  raw.define(onlineChangeCountPath, { typeName: "UDINT", bytes: Uint8Array.of(0, 0, 0, 0) });
  raw.define("MAIN.i", { typeName: "UDINT", bytes: Uint8Array.of(7, 0, 0, 0) });
  raw.define("TestGlobals.TestComponentA", { typeName: "ST_ComponentA", bytes: componentA(true, 1.5) });
  raw.define("TestGlobals.TestUnion", { typeName: "U_Register", bytes: Uint8Array.of(0xff, 0xff, 0xff, 0xff) });
  raw.define(parentPath, { typeName: "ST_ComponentF", bytes: componentF(0x1000n) });
  raw.define(referencePath, { typeName: "ST_ComponentB", bytes: componentB(3) });
  const port = new CodecAdsPort(raw, layout);
  await port.connect();
  return { raw, port };
}

/** Makes every read and subscribe on `path` answer ADS 1796, as an unset reference's handle does, until the returned function sets it. */
function unset(raw: FakeRawAds, path: string): () => void {
  const read = raw.read.bind(raw);
  const subscribe = raw.subscribe.bind(raw);
  vi.spyOn(raw, "read").mockImplementation((target, byteSize) =>
    target === path ? Promise.reject(new FakeAdsError(1796)) : read(target, byteSize),
  );
  vi.spyOn(raw, "subscribe").mockImplementation((target, byteSize, cycleTimeMs, onData) =>
    target === path ? Promise.reject(new FakeAdsError(1796)) : subscribe(target, byteSize, cycleTimeMs, onData),
  );
  return () => {
    vi.restoreAllMocks();
  };
}

describe("CodecAdsPort", () => {
  it("reads a path sized from the layout table and decodes it", async () => {
    const { raw, port } = await connected();
    const read = vi.spyOn(raw, "read");

    await expect(port.read("TestGlobals.TestComponentA")).resolves.toEqual({ TestBOOL: true, TestREAL: 1.5 });
    expect(read).toHaveBeenCalledWith("TestGlobals.TestComponentA", 8);
  });

  it("checks, reads and subscribes by a changed layout once it is given one", async () => {
    const { raw, port } = await connected();
    const path = "TestGlobals.TestComponentA";
    raw.defineLayout("ST_ComponentA", changedComponentA);
    raw.define(path, { typeName: "ST_ComponentA", bytes: bytes(12, (view) => { view.setFloat32(8, 2.5, true); }) });
    expect((await port.checkPaths([path, "MAIN.i"])).mismatched).toEqual([path]);

    const types = { ...layout.types, ST_ComponentA: { ...changedComponentA, hash: "" } };
    port.useLayout(hashed({ ...layout, types }));

    expect((await port.checkPaths([path, "MAIN.i"])).mismatched).toEqual([]);
    await expect(port.read(path)).resolves.toEqual({ TestBOOL: false, TestREAL: 2.5 });
    const values: unknown[] = [];
    await port.subscribe(path, 10, (value) => values.push(value));
    await vi.waitFor(() => {
      expect(values).toEqual([{ TestBOOL: false, TestREAL: 2.5 }]);
    });
  });

  it("rejects a path the layout table cannot resolve", async () => {
    const { port } = await connected();

    await expect(port.read("MAIN.missing")).rejects.toThrow(CodecError);
  });

  it("writes the encoded bytes to the path without reading first", async () => {
    const { raw, port } = await connected();
    const read = vi.spyOn(raw, "read");

    await port.write("TestGlobals.TestComponentA", { TestBOOL: false, TestREAL: -2 });

    expect(read).not.toHaveBeenCalled();
    expect(raw.writes).toEqual([{ path: "TestGlobals.TestComponentA", data: componentA(false, -2) }]);
  });

  it("widens a union member's write to the whole union, zero-filled", async () => {
    const { raw, port } = await connected();
    const read = vi.spyOn(raw, "read");

    await port.write("TestGlobals.TestUnion.Low", 0x1234);

    expect(read).not.toHaveBeenCalled();
    expect(raw.writes).toEqual([{ path: "TestGlobals.TestUnion", data: Uint8Array.of(0x34, 0x12, 0, 0) }]);
  });

  it("rejects a value that does not fit before anything is written", async () => {
    const { raw, port } = await connected();

    await expect(port.write("MAIN.i", -1)).rejects.toThrow(CodecError);
    expect(raw.writes).toEqual([]);
  });

  it("subscribes sized from the layout table, delivers the current value and each change, and releases", async () => {
    const { raw, port } = await connected();
    const values: unknown[] = [];

    const handle = await port.subscribe("MAIN.i", 10, (value) => values.push(value));
    await vi.waitFor(() => {
      expect(values).toEqual([7]);
    });
    raw.setBytes("MAIN.i", Uint8Array.of(8, 0, 0, 0));

    expect(values).toEqual([7, 8]);
    expect(raw.activeSubscriptions()).toEqual([{ id: 1, path: "MAIN.i", byteSize: 4, cycleTimeMs: 10 }]);
    expect(handle.path).toBe("MAIN.i");

    await port.unsubscribe(handle);

    expect(raw.activeSubscriptions()).toEqual([]);
  });

  it("reads a struct with its reference member filled through the member's handle", async () => {
    const { port } = await connected();

    const value = await port.read(parentPath);

    expect(value).toEqual({ PointerToStruct: 0x1000n, ReferenceToStruct: componentBValue(3) });
  });

  it("reads an unset reference member as undefined", async () => {
    const { raw, port } = await connected();
    unset(raw, referencePath);

    const value = await port.read(parentPath);

    expect(value).toEqual({ PointerToStruct: 0x1000n, ReferenceToStruct: undefined });
  });

  it("opens one more notification per reference member and merges it into the parent's value", async () => {
    const { raw, port } = await connected();
    const values: unknown[] = [];

    const handle = await port.subscribe(parentPath, 10, (value) => values.push(value));
    await vi.waitFor(() => {
      expect(values).toEqual([{ PointerToStruct: 0x1000n, ReferenceToStruct: componentBValue(3) }]);
    });

    expect(raw.activeSubscriptions().map(({ path, byteSize }) => [path, byteSize])).toEqual([
      [parentPath, 16],
      [referencePath, 16],
    ]);

    raw.setBytes(referencePath, componentB(4));

    expect(values.at(-1)).toEqual({ PointerToStruct: 0x1000n, ReferenceToStruct: componentBValue(4) });

    raw.setBytes(parentPath, componentF(0x1100n));

    expect(values.at(-1)).toEqual({ PointerToStruct: 0x1100n, ReferenceToStruct: componentBValue(4) });

    await port.unsubscribe(handle);

    expect(raw.activeSubscriptions()).toEqual([]);
  });

  it("subscribes to a struct whose reference is unset with the member undefined", async () => {
    const { raw, port } = await connected();
    unset(raw, referencePath);
    const values: unknown[] = [];

    await port.subscribe(parentPath, 10, (value) => values.push(value));
    await vi.waitFor(() => {
      expect(values).toEqual([{ PointerToStruct: 0x1000n, ReferenceToStruct: undefined }]);
    });

    expect(raw.activeSubscriptions().map(({ path }) => path)).toEqual([parentPath]);
  });

  it("gives an unset reference's own path an unreadable with its ADS code, and leaves the member undefined in its parent", async () => {
    const { raw, port } = await connected();
    unset(raw, referencePath);
    const failures: UnreadableMessage[] = [];
    const values: unknown[] = [];
    const leaf = new PathSubscription(port, referencePath, 10);
    leaf.add({
      push: (update) => values.push(update.value),
      unreadable: (message) => failures.push(message),
      readable: () => undefined,
    });

    await expect(leaf.register()).rejects.toThrow("1796");

    expect(failures).toStrictEqual([{ op: "unreadable", path: referencePath, reason: subscribeFailedReason, adsError: 1796 }]);
    expect(values).toEqual([]);
    expect(raw.activeSubscriptions()).toEqual([]);

    await port.subscribe(parentPath, 10, (value) => values.push(value));
    await vi.waitFor(() => {
      expect(values).toStrictEqual([{ PointerToStruct: 0x1000n, ReferenceToStruct: undefined }]);
    });
  });

  it("puts a member's value in its parent once the reference is set, and repeats nothing while it is unset", async () => {
    const { raw, port } = await connected();
    const set = unset(raw, referencePath);
    const values: unknown[] = [];
    const handle = await port.subscribe(parentPath, 10, (value) => values.push(value));
    await vi.waitFor(() => {
      expect(values).toHaveLength(1);
    });

    await port.retryUnsetMembers(16);
    expect(values).toHaveLength(1);

    set();
    await port.retryUnsetMembers(16);

    expect(values.slice(1)).toEqual([{ PointerToStruct: 0x1000n, ReferenceToStruct: componentBValue(3) }]);

    await port.retryUnsetMembers(16);
    expect(raw.activeSubscriptions(referencePath)).toHaveLength(1);

    await port.unsubscribe(handle);
    expect(raw.activeSubscriptions()).toEqual([]);
  });

  it("drops a member's value from its parent when the reference loses its target, and opens it again", async () => {
    const { raw, port } = await connected();
    const values: unknown[] = [];
    await port.subscribe(parentPath, 10, (value) => values.push(value));
    await vi.waitFor(() => {
      expect(values).toHaveLength(1);
    });

    raw.loseTarget(referencePath);
    expect(values.at(-1)).toEqual({ PointerToStruct: 0x1000n, ReferenceToStruct: undefined });

    raw.define(referencePath, { typeName: "ST_ComponentB", bytes: componentB(5) });
    await port.retryUnsetMembers(16);

    expect(values.at(-1)).toEqual({ PointerToStruct: 0x1000n, ReferenceToStruct: componentBValue(5) });
    expect(raw.activeSubscriptions(referencePath)).toHaveLength(1);
  });

  it("reports the loss of a reference's own target, and delivers no value for it", async () => {
    const { raw, port } = await connected();
    const values: unknown[] = [];
    const losses: unknown[] = [];
    await port.subscribe(referencePath, 10, (value) => values.push(value), (error) => losses.push(error));
    await vi.waitFor(() => {
      expect(values).toHaveLength(1);
    });

    raw.loseTarget(referencePath);

    expect(values).toHaveLength(1);
    expect(losses.map(adsErrorCode)).toEqual([1796]);
  });

  it("releases the parent's notification when a member's subscribe fails", async () => {
    const { raw, port } = await connected();
    const subscribe = raw.subscribe.bind(raw);
    vi.spyOn(raw, "subscribe").mockImplementation((target, byteSize, cycleTimeMs, onData) =>
      target === referencePath ? Promise.reject(new FakeAdsError(1808)) : subscribe(target, byteSize, cycleTimeMs, onData),
    );

    await expect(port.subscribe(parentPath, 10, () => undefined)).rejects.toThrow("1808");
    expect(raw.activeSubscriptions()).toEqual([]);
  });

  it("passes PLC-state changes through from the raw seam", async () => {
    const { raw, port } = await connected();
    const changes: PlcStateChange[] = [];
    port.onPlcState((change) => changes.push(change));

    raw.setPlcState(PlcState.stop);

    expect(changes.map((change) => change.current)).toEqual([PlcState.stop]);
  });
});

describe("CodecAdsPort drift", () => {
  it("releases only the notification of a path whose live type changed, and rejects its reads, writes and subscribes", async () => {
    const { raw, port } = await connected();
    await port.subscribe("MAIN.i", 10, () => undefined);
    await port.subscribe("TestGlobals.TestComponentA", 10, () => undefined);
    raw.defineLayout("ST_ComponentA", changedComponentA);

    const check = await port.checkPaths(["MAIN.i", "TestGlobals.TestComponentA"]);

    expect(check).toEqual({ matched: ["MAIN.i"], mismatched: ["TestGlobals.TestComponentA"] });
    expect(raw.activeSubscriptions().map(({ path }) => path)).toEqual(["MAIN.i"]);
    await expect(port.read("TestGlobals.TestComponentA")).rejects.toThrow(DriftError);
    await expect(port.write("TestGlobals.TestComponentA", { TestBOOL: false, TestREAL: 0 })).rejects.toThrow(DriftError);
    await expect(port.subscribe("TestGlobals.TestComponentA", 10, () => undefined)).rejects.toThrow(DriftError);
  });

  it("mismatches a path the PLC lacks or holds under another type name", async () => {
    const { raw, port } = await connected();
    raw.remove("MAIN.i");
    raw.define("TestGlobals.TestComponentA", { typeName: "ST_ComponentB", bytes: componentB(1) });

    const check = await port.checkPaths(["MAIN.i", "TestGlobals.TestComponentA"]);

    expect(check.mismatched).toEqual(["MAIN.i", "TestGlobals.TestComponentA"]);
  });

  it("checks a path on first use and keeps the verdict until the next online change", async () => {
    const { raw, port } = await connected();
    const symbolInfo = vi.spyOn(raw, "symbolInfo");
    const counts: number[] = [];
    await port.watchOnlineChanges((count) => counts.push(count));

    await port.read("TestGlobals.TestComponentA");
    raw.defineLayout("ST_ComponentA", changedComponentA);
    await port.read("TestGlobals.TestComponentA");

    expect(symbolInfo).toHaveBeenCalledTimes(1);

    raw.setBytes(onlineChangeCountPath, Uint8Array.of(1, 0, 0, 0));

    expect(counts).toEqual([1]);
    await expect(port.read("TestGlobals.TestComponentA")).rejects.toThrow(DriftError);
  });

  it("checks a union member's write against the union it widens to", async () => {
    const { raw, port } = await connected();
    raw.defineLayout("U_Register", { kind: LayoutKind.union, bitSize: 32, members: [] });

    await expect(port.write("TestGlobals.TestUnion.Low", 1)).rejects.toThrow(DriftError);
    expect(raw.writes).toEqual([]);
  });

  it("watches the online-change count at 200 ms and calls back on each increment after the first value", async () => {
    const { raw, port } = await connected();
    const counts: number[] = [];

    const watch = await port.watchOnlineChanges((count) => counts.push(count));
    raw.setBytes(onlineChangeCountPath, Uint8Array.of(0, 0, 0, 0));
    raw.setBytes(onlineChangeCountPath, Uint8Array.of(1, 0, 0, 0));
    raw.setBytes(onlineChangeCountPath, Uint8Array.of(2, 0, 0, 0));

    expect(counts).toEqual([1, 2]);
    expect(raw.activeSubscriptions()).toEqual([{ id: 1, path: onlineChangeCountPath, byteSize: 4, cycleTimeMs: 200 }]);
    expect(watch.path).toBe(onlineChangeCountPath);

    await port.unsubscribe(watch);

    expect(raw.activeSubscriptions()).toEqual([]);
  });
});
