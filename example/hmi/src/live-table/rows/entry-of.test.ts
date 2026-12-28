import { createRoot } from "@twincat-ts/react";
import { describe, expect, it } from "vitest";

import { descriptor } from "../../generated/plc/descriptor.ts";
import type { PlcTree } from "../../generated/plc/tree.ts";
import { ArrayRow } from "./array-row.ts";
import { BranchRow } from "./branch-row.ts";
import { entryOf } from "./entry-of.ts";
import { arrayRows, booleanRows, enumRows, floatRows, integerRows, pointerRows, stringRows, structRows, timeRows } from "./symbols.ts";
import type { TableEntry } from "./table-entry.ts";

const plc = createRoot<PlcTree>(descriptor);
const globals = plc.TestGlobals;

function branchOf(entry: TableEntry): BranchRow {
  if (!(entry instanceof BranchRow)) {
    throw new Error(`${entry.node.path} is no branch.`);
  }

  return entry;
}

describe("entryOf", () => {
  it("opens a struct into a row per member, in declaration order", () => {
    const row = branchOf(entryOf(globals.TestComponentB));

    expect(row.summary).toBe("3 members");
    expect(row.entries.map((entry) => entry.node.path.split(".").at(-1))).toEqual(["bActive", "stSub", "fActualSpeed"]);
    expect(row.entries[1]).toBeInstanceOf(BranchRow);
  });

  it("lists a member whose name the node API takes", () => {
    const row = branchOf(entryOf(globals.TestShadowedNames));

    expect(row.entries.map((entry) => entry.typeLabel)).toHaveLength(2);
    expect(row.entries.map((entry) => entry.node.path)).toContain("TestGlobals.TestShadowedNames.value");
  });

  it("offers Edit only where one write can carry the struct", () => {
    const offered = (entry: TableEntry) => branchOf(entry).draftNode !== undefined;

    expect(offered(entryOf(globals.TestComponentC))).toBe(true);
    expect(offered(entryOf(globals.TestBits))).toBe(true);
    // A function block, a pointer inside, an array inside, a marked member, and a marked union.
    expect(offered(entryOf(plc.MAIN.LinearAxis))).toBe(false);
    expect(offered(entryOf(globals.TestComponentF))).toBe(false);
    expect(offered(entryOf(plc.MAIN.Recipe))).toBe(false);
    expect(offered(entryOf(globals.TestPacked))).toBe(false);
    expect(offered(entryOf(globals.TestUnion))).toBe(false);
  });

  it("opens an array of structs into a row per element, by the PLC's indices", () => {
    const row = branchOf(entryOf(globals.TestArrays.Structs));

    expect(row.summary).toBe("5 elements");
    expect(row.entries.map((entry) => entry.node.path.slice(row.node.path.length))).toEqual(["[-2]", "[-1]", "[0]", "[1]", "[2]"]);
  });

  it("makes a grid of every array of values, nested ones included", () => {
    expect(entryOf(globals.TestArrays.Nested)).toBeInstanceOf(ArrayRow);
    expect(entryOf(plc.MAIN.Matrix)).toBeInstanceOf(ArrayRow);
  });

  it("gives every symbol of a flat category a control", () => {
    const flat = [integerRows, floatRows, booleanRows, timeRows, stringRows, enumRows].flat();
    const withoutControl = flat.filter((entry) => !("parser" in entry) && !("toggled" in entry));

    expect(withoutControl.map((entry) => entry.node.path)).toEqual([]);
  });

  it("only reads pointers and references", () => {
    expect(pointerRows.map((entry) => "fixedNote" in entry && entry.fixedNote)).toEqual([
      "Read-only: a memory address",
      "Read-only: a memory address",
      "Read-only: shows the value it refers to",
      "Read-only: shows the value it refers to",
    ]);
  });

  it("builds every row of every struct and array, library types included", () => {
    const paths: string[] = [];
    const walk = (entry: TableEntry) => {
      paths.push(entry.node.path);
      if (entry instanceof BranchRow) {
        entry.entries.forEach(walk);
      }
    };
    [...structRows, ...arrayRows].forEach(walk);

    expect(paths.length).toBeGreaterThan(200);
    expect(new Set(paths).size).toBe(paths.length);
  });
});
