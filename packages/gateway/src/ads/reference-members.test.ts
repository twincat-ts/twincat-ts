import { LayoutKind, type ProgramLayout } from "@twincat-ts/protocol";
import { describe, expect, it, vi } from "vitest";

import { LayoutTable } from "../codec/layout-table.ts";
import { examplePlcLayout } from "../codec/example-plc-layout.ts";
import { ValueCodec } from "../codec/value-codec.ts";
import { FakeAdsError } from "./raw/fake-ads-client.ts";
import { FakeRawAds } from "./raw/fake-raw-ads.ts";
import { isUnsetReference, ReferenceMembers } from "./reference-members.ts";

const parentPath = "TestGlobals.TestComponentF";
const memberPath = "TestGlobals.TestComponentF.ReferenceToStruct";

/** The example layout plus `MAIN.Holders`, an array of reference-holding structs with a lower bound of 1. */
const layout: ProgramLayout = {
  types: {
    ...examplePlcLayout.types,
    "ARRAY [1..2] OF ST_ComponentF": {
      kind: LayoutKind.array,
      bitSize: 256,
      elementType: "ST_ComponentF",
      elementBitSize: 128,
      dimensions: [{ lower: 1, length: 2 }],
      hash: "0000000000000000",
    },
  },
  symbols: { ...examplePlcLayout.symbols, "MAIN.Holders": "ARRAY [1..2] OF ST_ComponentF" },
};

const table = new LayoutTable(layout);
const codec = new ValueCodec(table);

/** The 16 bytes of an `ST_ComponentB` with `bActive` set and the given speed. */
function componentB(speed: number): Uint8Array {
  const bytes = new Uint8Array(16);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, 1);
  view.setFloat32(8, 0.5, true);
  view.setFloat32(12, speed, true);
  return bytes;
}

/** `ST_ComponentB` as the codec decodes `componentB(speed)`. */
function componentBValue(speed: number): unknown {
  return { bActive: true, stSub: { TestBOOL: false, TestREAL: 0.5 }, fActualSpeed: speed };
}

/** A connected fake holding the reference member's target at its own path. */
async function connected(): Promise<FakeRawAds> {
  const raw = new FakeRawAds();
  raw.define(memberPath, { typeName: "ST_ComponentB", bytes: componentB(3) });
  await raw.connect();
  return raw;
}

describe("ReferenceMembers", () => {
  it("fills a reference member with a handle read sized from the layout table", async () => {
    const raw = await connected();
    const read = vi.spyOn(raw, "read");
    const members = new ReferenceMembers(raw, table, codec, parentPath);

    const filled = await members.fill({ PointerToStruct: 16n, ReferenceToStruct: undefined });

    expect(members.paths).toEqual([memberPath]);
    expect(read).toHaveBeenCalledWith(memberPath, 16);
    expect(filled).toEqual({ PointerToStruct: 16n, ReferenceToStruct: componentBValue(3) });
  });

  it("leaves an unset reference undefined when its handle answers ADS 1796", async () => {
    const raw = await connected();
    const members = new ReferenceMembers(raw, table, codec, parentPath);
    raw.rejectNext("read", new FakeAdsError(1796));

    const filled = await members.fill({ PointerToStruct: 0n, ReferenceToStruct: undefined });

    expect(filled).toEqual({ PointerToStruct: 0n, ReferenceToStruct: undefined });
  });

  it("rejects on any other ADS error", async () => {
    const raw = await connected();
    const members = new ReferenceMembers(raw, table, codec, parentPath);
    raw.rejectNext("read", new FakeAdsError(1808));

    await expect(members.read(memberPath)).rejects.toThrow("1808");
  });

  it("merges members into array elements at their 0-based positions, without changing the input", () => {
    const raw = new FakeRawAds();
    const members = new ReferenceMembers(raw, table, codec, "MAIN.Holders");
    const decoded = [
      { PointerToStruct: 1n, ReferenceToStruct: undefined },
      { PointerToStruct: 2n, ReferenceToStruct: undefined },
    ];
    const updates = new Map([["MAIN.Holders[2].ReferenceToStruct", 42]]);

    const merged = members.merge(decoded, updates);

    expect(members.paths).toEqual(["MAIN.Holders[1].ReferenceToStruct", "MAIN.Holders[2].ReferenceToStruct"]);
    expect(merged).toEqual([
      { PointerToStruct: 1n, ReferenceToStruct: undefined },
      { PointerToStruct: 2n, ReferenceToStruct: 42 },
    ]);
    expect(decoded[1]).toEqual({ PointerToStruct: 2n, ReferenceToStruct: undefined });
  });

  it("rejects a merge of a path that is not one of its members", () => {
    const members = new ReferenceMembers(new FakeRawAds(), table, codec, parentPath);

    expect(() => members.merge({}, new Map([["TestGlobals.TestComponentF.PointerToStruct", 1]]))).toThrow("REFERENCE TO");
  });

  it("finds no members in a struct without references and returns its value unchanged", async () => {
    const raw = await connected();
    const members = new ReferenceMembers(raw, table, codec, "TestGlobals.TestComponentA");
    const value = { TestBOOL: true, TestREAL: 1 };

    await expect(members.fill(value)).resolves.toEqual(value);
    expect(members.paths).toEqual([]);
  });
});

describe("isUnsetReference", () => {
  it("is true only for ADS error 1796", () => {
    expect(isUnsetReference(new FakeAdsError(1796))).toBe(true);
    expect(isUnsetReference(new FakeAdsError(1812))).toBe(false);
    expect(isUnsetReference(new Error("ADS error 1796."))).toBe(false);
  });
});
