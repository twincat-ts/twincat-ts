import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { Program } from "./program.ts";
import { TypeRef } from "./type-ref.ts";

const sample = readFileSync(new URL("../../fixtures/sample.tmc", import.meta.url), "utf8");
const program = Program.fromTmc(sample);

function ref(name: string, guid?: string, namespace?: string): TypeRef {
  return new TypeRef({ name, guid, namespace, pointerDepth: 0, isReference: false });
}

describe("Program.fromTmc", () => {
  it("reads every data type and symbol of the sample", () => {
    expect(program.dataTypes).toHaveLength(62);
    expect(program.symbols).toHaveLength(171);
  });

  it("reads the target platform", () => {
    expect(program.targetPlatform).toBe("TwinCAT OS (x64-E)");
  });
});

describe("Program.pointerBits", () => {
  it.each([
    ["TwinCAT OS (x64)", 64],
    ["TwinCAT OS (x64-E)", 64],
    ["TwinCAT OS (ARMV8-A)", 64],
    ["TwinCAT RT (ARM64)", 64],
    ["TwinCAT RT (x86)", 32],
    ["TwinCAT RT (ARMT2)", 32],
    ["TwinCAT CE7 (ARMV7)", 32],
  ])("reads %s as %i-bit", (targetPlatform, expected) => {
    expect(new Program([], [], targetPlatform).pointerBits).toBe(expected);
  });

  it("is undefined when the .tmc states no target platform", () => {
    expect(new Program([], []).pointerBits).toBeUndefined();
  });
});

describe("Program.resolve", () => {
  it("resolves a user type by name", () => {
    expect(program.resolve(ref("ST_ComponentB"))?.bitSize).toBe(128);
  });

  it("resolves the target of a pointer member", () => {
    const componentF = program.resolve(ref("ST_ComponentF"));
    const pointer = componentF?.members.find((member) => member.name === "PointerToStruct");
    if (pointer === undefined) {
      throw new Error("ST_ComponentF.PointerToStruct is missing.");
    }

    expect(program.resolve(pointer.type)?.name).toBe("ST_ComponentB");
  });

  it("resolves a symbol's library type", () => {
    const ncToPlc = program.symbols.find((symbol) => symbol.name === "MAIN.X.Axis.NcToPlc");
    if (ncToPlc === undefined) {
      throw new Error("MAIN.X.Axis.NcToPlc is missing.");
    }

    expect(program.resolve(ncToPlc.type)?.namespace).toBe("MC");
  });

  it("tells same-named types apart by namespace", () => {
    expect(program.resolve(ref("Global_Variables", undefined, "Tc2_MC2"))?.namespace).toBe("Tc2_MC2");
    expect(program.resolve(ref("Global_Variables", undefined, "Tc2_System"))?.namespace).toBe("Tc2_System");
  });

  it("returns undefined for a primitive", () => {
    expect(program.resolve(ref("UDINT"))).toBeUndefined();
  });
});
