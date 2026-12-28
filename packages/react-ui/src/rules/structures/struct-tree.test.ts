import { describe, expect, it } from "vitest";

import type { LiveNode } from "../shared/live-node.ts";
import { FakeLiveNode } from "../testing/fake-live-node.ts";
import { ownMarks } from "../testing/own-marks.ts";
import { fakeTypes } from "../testing/fake-types.ts";
import { LeafFamily } from "./leaf-type.ts";
import { StructTree, TreeBranch, TreeLeaf } from "./struct-tree.ts";

function leaf(path: string, typeName: string): LiveNode<unknown> {
  return new FakeLiveNode<unknown>(path, typeName);
}

function struct(path: string, typeName: string, members: readonly LiveNode<unknown>[]): LiveNode<unknown> {
  return Object.assign(new FakeLiveNode<unknown>(path, typeName), { members });
}

function arrayOf(path: string, typeName: string, elementType: string): LiveNode<unknown> {
  const array = {
    bounds: [{ lower: 1, upper: 2 }],
    at: (index: number) => leaf(`${path}[${String(index)}]`, elementType),
  };
  return Object.assign(new FakeLiveNode<unknown>(path, typeName), array);
}

describe("StructTree", () => {
  it("walks members depth first, with their labels and member paths", () => {
    const sub = struct("Root.stSub", "ST_Sub", [leaf("Root.stSub.bOn", "BOOL")]);
    const tree = new StructTree(struct("Root", "ST_Root", [leaf("Root.nId", "T_Percent"), sub]), fakeTypes, ownMarks);

    expect(tree.leaves.map((each) => each.label)).toEqual(["nId", "stSub.bOn"]);
    expect(tree.leaves[1]?.memberPath).toEqual(["stSub", "bOn"]);
    expect(tree.leaves[1]?.depth).toBe(1);
    expect(tree.entries[1]).toBeInstanceOf(TreeBranch);
    expect(tree.acceptsWholeWrite).toBe(true);
  });

  it("resolves a leaf's type through the table it was given", () => {
    const tree = new StructTree(struct("Root", "ST_Root", [leaf("Root.nId", "T_Percent")]), fakeTypes, ownMarks);

    expect(tree.leaves[0]?.type.range).toEqual({ min: 0n, max: 100n });
  });

  it("reads a struct with a member named like array API as a struct", () => {
    const members = [leaf("Root.bounds", "INT"), leaf("Root.at", "INT")];
    const node = Object.assign(new FakeLiveNode<unknown>("Root", "ST_Root"), { members, bounds: members[0], at: members[1] });

    const tree = new StructTree(node, fakeTypes, ownMarks);

    expect(tree.leaves.map((each) => each.label)).toEqual(["bounds", "at"]);
    expect(tree.holdsArray).toBe(false);
  });

  it("walks an array element by element, and refuses a whole write over it", () => {
    const tree = new StructTree(struct("Root", "ST_Root", [arrayOf("Root.values", "ARRAY [1..2] OF WORD", "WORD")]), fakeTypes, ownMarks);

    expect(tree.leaves.map((each) => each.label)).toEqual(["values[1]", "values[2]"]);
    expect(tree.holdsArray).toBe(true);
    expect(tree.acceptsWholeWrite).toBe(false);
  });

  it("refuses a whole write of a function block", () => {
    const type = { name: "FB_Block", comment: undefined, attributes: { PouType: "FunctionBlock" } };
    const meta = { comment: undefined, attributes: {}, type };
    const members = [leaf("Block.bBusy", "BOOL")];

    const tree = new StructTree(Object.assign(new FakeLiveNode<unknown>("Block"), { meta, members }), fakeTypes, ownMarks);

    expect(tree.holdsFunctionBlock).toBe(true);
    expect(tree.acceptsWholeWrite).toBe(false);
  });

  it("shows a leaf root as its single line", () => {
    const tree = new StructTree(leaf("Pointer", "POINTER TO INT"), fakeTypes, ownMarks);

    expect(tree.entries[0]).toBeInstanceOf(TreeLeaf);
    expect(tree.leaves[0]?.type.family).toBe(LeafFamily.address);
    expect(tree.acceptsWholeWrite).toBe(false);
  });
});
