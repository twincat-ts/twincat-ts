import { LayoutKind, type ProgramLayout, type StructLayout, TypeHasher } from "@twincat-ts/protocol";
import { describe, expect, it, vi } from "vitest";

import { examplePlcLayout } from "../codec/example-plc-layout.ts";
import { DriftError } from "./drift-error.ts";
import { PathDrift } from "./path-drift.ts";
import { FakeRawAds } from "./raw/fake-raw-ads.ts";

const counter = "MAIN.i";
const componentA = "TestGlobals.TestComponentA";
const componentB = "TestGlobals.TestComponentB";
const componentF = "TestGlobals.TestComponentF";
const subMember = "TestGlobals.TestComponentB.stSub";
const register = "MAIN.Registers[0]";
const componentReference = "MAIN.ComponentReference";
const cycleReference = "MAIN.CycleReference";
const referenceMember = "TestGlobals.TestComponentF.ReferenceToStruct";

/** `ST_ComponentA` with its `REAL` moved. */
const changedComponentA: StructLayout = {
  kind: LayoutKind.struct,
  bitSize: 96,
  members: [
    { name: "TestBOOL", bitOffset: 0, bitSize: 8, type: "BOOL" },
    { name: "TestREAL", bitOffset: 64, bitSize: 32, type: "REAL" },
  ],
};

/** `ST_ComponentB` with its speed retyped. */
const changedComponentB: StructLayout = {
  kind: LayoutKind.struct,
  bitSize: 128,
  members: [
    { name: "bActive", bitOffset: 0, bitSize: 8, type: "BOOL" },
    { name: "stSub", bitOffset: 32, bitSize: 64, type: "ST_ComponentA" },
    { name: "fActualSpeed", bitOffset: 96, bitSize: 32, type: "DINT" },
  ],
};

/** `program` with each type's hash computed as codegen computes it. */
function hashed(program: ProgramLayout): ProgramLayout {
  const hasher = new TypeHasher(program.types);
  const entries = Object.entries(program.types).map(([name, entry]) => [name, { ...entry, hash: hasher.hash(name) }]);
  return { ...program, types: Object.fromEntries(entries) as ProgramLayout["types"] };
}

const layout = hashed(examplePlcLayout);

/** A connected fake holding the test paths and every example layout, and a `PathDrift` over it. */
async function driftOver(): Promise<{ raw: FakeRawAds; drift: PathDrift }> {
  const raw = new FakeRawAds();
  for (const [name, entry] of Object.entries(layout.types)) {
    raw.defineLayout(name, entry);
  }

  raw.define(counter, { typeName: "UDINT", bytes: new Uint8Array(4) });
  raw.define(componentA, { typeName: "ST_ComponentA", bytes: new Uint8Array(8) });
  raw.define(componentB, { typeName: "ST_ComponentB", bytes: new Uint8Array(16) });
  raw.define(componentF, { typeName: "ST_ComponentF", bytes: new Uint8Array(16) });
  raw.define(subMember, { typeName: "ST_ComponentA", bytes: new Uint8Array(8) });
  raw.define(register, { typeName: "U_Register", bytes: new Uint8Array(4) });
  raw.define(componentReference, { typeName: "ST_ComponentB", bytes: new Uint8Array(16) });
  raw.define(cycleReference, { typeName: "UDINT", bytes: new Uint8Array(4) });
  raw.define(referenceMember, { typeName: "ST_ComponentB", bytes: new Uint8Array(16) });
  await raw.connect();
  return { raw, drift: new PathDrift(raw, layout) };
}

describe("PathDrift check", () => {
  it("matches root, member, element and reference paths whose live types hash as generated", async () => {
    const { drift } = await driftOver();
    const paths = [counter, componentA, componentB, componentF, subMember, register, componentReference];

    await expect(drift.check(paths)).resolves.toEqual({ matched: paths, mismatched: [] });
  });

  it("marks only the paths whose types hold a changed type", async () => {
    const { raw, drift } = await driftOver();
    raw.defineLayout("ST_ComponentA", changedComponentA);

    const check = await drift.check([counter, componentA, componentB, subMember, register]);

    expect(check).toEqual({ matched: [counter, register], mismatched: [componentA, componentB, subMember] });
  });

  it("matches an array of an alias that the PLC reports as the array of its base", async () => {
    const speeds = "TestGlobals.TestAliases.Speeds";
    const { raw, drift } = await driftOver();
    const generated = layout.types["ARRAY [1..3] OF T_Speed"];
    if (generated?.kind !== LayoutKind.array) {
      throw new Error("The example has no array of T_Speed.");
    }

    raw.defineLayout("ARRAY [1..3] OF T_Speed", undefined);
    raw.defineLayout("ARRAY [1..3] OF LREAL", { ...generated, elementType: "LREAL" });
    raw.define(speeds, { typeName: "ARRAY [1..3] OF LREAL", bytes: new Uint8Array(24) });

    await expect(drift.check([speeds])).resolves.toEqual({ matched: [speeds], mismatched: [] });

    raw.defineLayout("ARRAY [1..3] OF REAL", { ...generated, elementType: "REAL" });
    raw.define(speeds, { typeName: "ARRAY [1..3] OF REAL", bytes: new Uint8Array(24) });
    drift.reset();

    await expect(drift.check([speeds])).resolves.toEqual({ matched: [], mismatched: [speeds] });
  });

  it("marks nothing when a type no path uses changes", async () => {
    const { raw, drift } = await driftOver();
    raw.defineLayout("ST_ComponentD", changedComponentA);

    const check = await drift.check([counter, componentA, componentB]);

    expect(check.mismatched).toEqual([]);
  });

  it("marks a path holding a REFERENCE TO whose target type changed", async () => {
    const { raw, drift } = await driftOver();
    raw.defineLayout("ST_ComponentB", changedComponentB);

    const check = await drift.check([componentF, componentReference, componentA]);

    expect(check).toEqual({ matched: [componentA], mismatched: [componentF, componentReference] });
  });

  it("marks a path the PLC lacks, holds under another type name, or the layout table lacks", async () => {
    const { raw, drift } = await driftOver();
    raw.remove(counter);
    raw.define(componentA, { typeName: "ST_ComponentB", bytes: new Uint8Array(16) });
    raw.defineLayout("U_Register", undefined);
    const symbolInfo = vi.spyOn(raw, "symbolInfo");

    const check = await drift.check([counter, componentA, register, "MAIN.unknown"]);

    expect(check.mismatched).toEqual([counter, componentA, register, "MAIN.unknown"]);
    expect(symbolInfo.mock.calls.map(([path]) => path)).toEqual([counter, componentA, register]);
  });

  it("fetches each live type once per check", async () => {
    const { raw, drift } = await driftOver();
    const typeLayout = vi.spyOn(raw, "typeLayout");

    await drift.check([componentA, componentB, subMember]);
    const fetched = typeLayout.mock.calls.map(([name]) => name);

    expect(fetched.toSorted()).toEqual(["BOOL", "REAL", "ST_ComponentA", "ST_ComponentB"]);

    await drift.check([componentA]);

    expect(typeLayout).toHaveBeenCalledTimes(fetched.length + 3);
  });
});

describe("PathDrift root references", () => {
  it("matches a root REFERENCE TO UDINT that ADS reports as UDINT", async () => {
    const { drift } = await driftOver();

    await expect(drift.check([cycleReference])).resolves.toEqual({ matched: [cycleReference], mismatched: [] });
  });

  it("marks a root REFERENCE TO reported under any name but its target", async () => {
    const { raw, drift } = await driftOver();
    raw.define(cycleReference, { typeName: "DINT", bytes: new Uint8Array(4) });
    raw.define(componentReference, { typeName: "REFERENCE TO ST_ComponentB", bytes: new Uint8Array(16) });

    const check = await drift.check([cycleReference, componentReference]);

    expect(check.mismatched).toEqual([cycleReference, componentReference]);
  });

  it("matches a root REFERENCE TO a struct reported as the struct until the struct changes", async () => {
    const { raw, drift } = await driftOver();

    await expect(drift.check([componentReference])).resolves.toEqual({ matched: [componentReference], mismatched: [] });

    raw.defineLayout("ST_ComponentB", changedComponentB);

    await expect(drift.check([componentReference])).resolves.toEqual({ matched: [], mismatched: [componentReference] });
  });

  it("hashes the target in place of the REFERENCE TO entry", async () => {
    const { raw, drift } = await driftOver();
    const typeLayout = vi.spyOn(raw, "typeLayout");

    await drift.check([componentReference]);

    expect(typeLayout).not.toHaveBeenCalledWith("REFERENCE TO ST_ComponentB");
    expect(typeLayout).toHaveBeenCalledWith("ST_ComponentB");
  });

  it("matches a plain root reported under its generated name", async () => {
    const { drift } = await driftOver();

    await expect(drift.check([counter, componentB])).resolves.toEqual({ matched: [counter, componentB], mismatched: [] });
  });
});

describe("PathDrift reference members", () => {
  it("matches a REFERENCE TO member that ADS reports as its target", async () => {
    const { drift } = await driftOver();

    await expect(drift.check([referenceMember])).resolves.toEqual({ matched: [referenceMember], mismatched: [] });
  });

  it("marks a REFERENCE TO member reported under any name but its target", async () => {
    const { raw, drift } = await driftOver();
    raw.define(referenceMember, { typeName: "ST_ComponentA", bytes: new Uint8Array(8) });

    await expect(drift.check([referenceMember])).resolves.toEqual({ matched: [], mismatched: [referenceMember] });

    raw.define(referenceMember, { typeName: "REFERENCE TO ST_ComponentB", bytes: new Uint8Array(16) });

    await expect(drift.check([referenceMember])).resolves.toEqual({ matched: [], mismatched: [referenceMember] });
  });

  it("marks a REFERENCE TO member whose target type changed", async () => {
    const { raw, drift } = await driftOver();
    raw.defineLayout("ST_ComponentB", changedComponentB);

    await expect(drift.check([referenceMember])).resolves.toEqual({ matched: [], mismatched: [referenceMember] });
  });
});

describe("PathDrift verdicts", () => {
  it("checks a path on first use and keeps the verdict until reset", async () => {
    const { raw, drift } = await driftOver();
    await drift.require(componentA);
    raw.defineLayout("ST_ComponentA", changedComponentA);

    await expect(drift.require(componentA)).resolves.toBeUndefined();

    drift.reset();

    await expect(drift.require(componentA)).rejects.toThrow(DriftError);
  });

  it("keeps each verdict of a check", async () => {
    const { raw, drift } = await driftOver();
    raw.defineLayout("ST_ComponentA", changedComponentA);
    await drift.check([counter, componentA]);
    const symbolInfo = vi.spyOn(raw, "symbolInfo");

    await expect(drift.require(counter)).resolves.toBeUndefined();
    await expect(drift.require(componentA)).rejects.toThrow(`"${componentA}" no longer matches`);
    expect(symbolInfo).not.toHaveBeenCalled();
  });

  it("returns but does not keep the verdicts of a check a reset overtook", async () => {
    const { raw, drift } = await driftOver();

    const checking = drift.check([componentA]);
    drift.reset();

    await expect(checking).resolves.toEqual({ matched: [componentA], mismatched: [] });

    const symbolInfo = vi.spyOn(raw, "symbolInfo");
    await drift.require(componentA);

    expect(symbolInfo).toHaveBeenCalledTimes(1);
  });
});
