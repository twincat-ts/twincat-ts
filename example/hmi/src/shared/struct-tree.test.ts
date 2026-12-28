import type { Attributes, NodeMeta } from "@twincat-ts/protocol";
import { createRoot, type LeafNode, type StructNode } from "@twincat-ts/react";
import { describe, expect, it } from "vitest";
import { LeafFamily, StructTree, TreeBranch, type TreeLeaf } from "@twincat-ts/react-ui";

import { descriptor } from "../generated/plc/descriptor.ts";
import type { PlcTree } from "../generated/plc/tree.ts";
import { plcTypes } from "./plc-types.ts";
import { readOnlyMarks } from "./read-only-marks.ts";

const plc = createRoot<PlcTree>(descriptor);

function labels(tree: StructTree): string[] {
  return tree.leaves.map((leaf) => leaf.label);
}

/** A real struct node with members named like array node API. */
const lookalike = createRoot<{ readonly Lookalike: StructNode<object> }>({
  members: [
    {
      kind: "struct",
      segment: "Lookalike",
      meta: { comment: undefined, attributes: {}, type: { name: "ST_Lookalike", comment: undefined, attributes: {} } },
      members: [
        { kind: "leaf", segment: "bounds", meta: { comment: undefined, attributes: {}, type: { name: "INT", comment: undefined, attributes: {} } } },
        { kind: "leaf", segment: "at", meta: { comment: undefined, attributes: {}, type: { name: "INT", comment: undefined, attributes: {} } } },
      ],
    },
  ],
});

function meta(typeName: string, attributes: Attributes = {}): NodeMeta {
  return { comment: undefined, attributes, type: { name: typeName, comment: undefined, attributes: {} } };
}

const marked: Attributes = { hmiReadOnly: true };

/** Real struct nodes with a mark on a branch: its leaves below are unmarked themselves. */
const markedBranch = createRoot<{
  readonly Held: StructNode<object, { readonly Inner: StructNode<object, { readonly Value: LeafNode<number> }> }>;
  readonly Open: StructNode<object>;
}>({
  members: [
    {
      kind: "struct",
      segment: "Held",
      meta: meta("ST_Held", marked),
      members: [
        {
          kind: "struct",
          segment: "Inner",
          meta: meta("ST_Inner"),
          members: [{ kind: "leaf", segment: "Value", meta: meta("INT") }],
        },
      ],
    },
    {
      kind: "struct",
      segment: "Open",
      meta: meta("ST_Open"),
      members: [
        { kind: "leaf", segment: "Free", meta: meta("INT") },
        {
          kind: "struct",
          segment: "Marked",
          meta: meta("ST_Inner", marked),
          members: [{ kind: "leaf", segment: "Value", meta: meta("INT") }],
        },
      ],
    },
  ],
});

describe("StructTree", () => {
  it("reads a real struct with a member named like array API as a struct", () => {
    const tree = new StructTree(lookalike.Lookalike, plcTypes, readOnlyMarks);

    expect(labels(tree)).toEqual(["bounds", "at"]);
    expect(tree.holdsArray).toBe(false);
  });

  it("lists inherited members first, in descriptor order, one leaf per line", () => {
    const tree = new StructTree(plc.TestGlobals.TestComponentC, plcTypes, readOnlyMarks);

    expect(labels(tree)).toEqual([
      "TestBOOL",
      "TestREAL",
      "TestA",
      "TestB",
      "TestC",
      "TestD.bActive",
      "TestD.stSub.TestBOOL",
      "TestD.stSub.TestREAL",
      "TestD.fActualSpeed",
    ]);
  });

  it("indents nested leaves by depth and keeps their member path", () => {
    const tree = new StructTree(plc.TestGlobals.TestComponentB, plcTypes, readOnlyMarks);
    const nested = tree.leaves.find((leaf) => leaf.label === "stSub.TestREAL");

    expect(nested?.depth).toBe(1);
    expect(nested?.memberPath).toEqual(["stSub", "TestREAL"]);
    expect(nested?.node.path).toBe("TestGlobals.TestComponentB.stSub.TestREAL");
  });

  it("shows every member view of a union, arrays element by element", () => {
    const tree = new StructTree(plc.TestGlobals.TestUnion, plcTypes, readOnlyMarks);

    expect(labels(tree)).toEqual([
      "Low",
      "Raw",
      "Value",
      "Bytes[0]",
      "Bytes[1]",
      "Bytes[2]",
      "Bytes[3]",
      "Words[0]",
      "Words[1]",
    ]);
    expect(tree.holdsArray).toBe(true);
    expect(tree.acceptsWholeWrite).toBe(false);
  });

  it("takes a packed struct whole", () => {
    const tree = new StructTree(plc.TestGlobals.TestPacked, plcTypes, readOnlyMarks);

    expect(tree.acceptsWholeWrite).toBe(true);
  });

  it("refuses a whole write of a function block and collapses its library struct", () => {
    const tree = new StructTree(plc.MAIN.LinearAxis, plcTypes, readOnlyMarks);
    const axis = tree.entries[0];

    expect(tree.holdsFunctionBlock).toBe(true);
    expect(tree.acceptsWholeWrite).toBe(false);
    expect(axis).toBeInstanceOf(TreeBranch);
    expect(axis instanceof TreeBranch && axis.startsCollapsed).toBe(true);
  });

  it("marks pointers and references, and refuses a whole write over them", () => {
    const tree = new StructTree(plc.TestGlobals.TestComponentF, plcTypes, readOnlyMarks);
    const families = tree.leaves.map((leaf) => leaf.type.family);

    expect(families).toEqual([LeafFamily.address, LeafFamily.reference]);
    expect(tree.holdsAddress).toBe(true);
    expect(tree.acceptsWholeWrite).toBe(false);
  });

  it("shows a leaf root as its single unlabelled line", () => {
    const tree = new StructTree(plc.MAIN.CyclePointer, plcTypes, readOnlyMarks);

    expect(labels(tree)).toEqual([""]);
    expect(tree.leaves[0]?.depth).toBe(0);
    expect(tree.acceptsWholeWrite).toBe(false);
  });

  describe("under the PLC's read-only marks", () => {
    function leafAt(tree: StructTree, label: string): TreeLeaf {
      const found = tree.leaves.find((leaf) => leaf.label === label);
      if (found === undefined) {
        throw new Error(`No leaf labelled ${label}.`);
      }

      return found;
    }

    it("closes every member of a marked root, with the root's note and no labels", () => {
      const tree = new StructTree(plc.TestGlobals.TestUnion, plcTypes, readOnlyMarks);
      const raw = leafAt(tree, "Raw");

      expect(plc.TestGlobals.TestUnion.Raw.meta.attributes.hmiReadOnly).toBeUndefined();
      expect(raw.readOnly).toBe(true);
      expect(raw.acceptsMemberWrite).toBe(false);
      expect(leafAt(tree, "Bytes[0]").acceptsMemberWrite).toBe(false);
      expect(tree.leaves.every((leaf) => leaf.readOnlyLabel === undefined)).toBe(true);
      expect(tree.rootMarked).toBe(true);
      expect(tree.holdsMarkedMember).toBe(false);
      expect(tree.allowsDraft).toBe(false);
      expect(tree.readOnlyNote).toBe("Read-only: the PLC marks this symbol hmiReadOnly.");
    });

    it("labels a marked member, refuses a draft, and leaves its siblings their member writes", () => {
      const tree = new StructTree(plc.TestGlobals.TestPacked, plcTypes, readOnlyMarks);
      const count = leafAt(tree, "Count");
      const flag = leafAt(tree, "Flag");

      expect(count.readOnly).toBe(true);
      expect(count.readOnlyLabel).toBe("(read-only)");
      expect(count.acceptsMemberWrite).toBe(false);
      expect(flag.readOnly).toBe(false);
      expect(flag.readOnlyLabel).toBeUndefined();
      expect(flag.acceptsMemberWrite).toBe(true);
      expect(tree.rootMarked).toBe(false);
      expect(tree.holdsMarkedMember).toBe(true);
      expect(tree.allowsDraft).toBe(false);
      expect(tree.readOnlyNote).toBe("Members shown (read-only) are marked hmiReadOnly by the PLC; each other member goes by its own path.");
    });

    it("reaches a marked member through an array of unions", () => {
      const tree = new StructTree(plc.MAIN.Registers, plcTypes, readOnlyMarks);
      const low = leafAt(tree, "[1].Low");
      const raw = leafAt(tree, "[1].Raw");

      expect(low.node).toBe(plc.MAIN.Registers.at(1).Low);
      expect(low.readOnlyLabel).toBe("(read-only)");
      expect(low.acceptsMemberWrite).toBe(false);
      expect(raw.readOnly).toBe(false);
      expect(raw.acceptsMemberWrite).toBe(true);
      expect(tree.readOnlyNote).toContain("Members shown (read-only)");
    });

    it("covers a tree whose root sits under a mark", () => {
      const branch = new StructTree(markedBranch.Held.Inner, plcTypes, readOnlyMarks);

      expect(branch.rootMarked).toBe(true);
      expect(branch.leaves[0]?.acceptsMemberWrite).toBe(false);
    });

    it("labels every leaf of a marked branch and leaves the rest of the tree open", () => {
      const tree = new StructTree(markedBranch.Open, plcTypes, readOnlyMarks);

      expect(leafAt(tree, "Marked.Value").readOnlyLabel).toBe("(read-only)");
      expect(leafAt(tree, "Marked.Value").acceptsMemberWrite).toBe(false);
      expect(leafAt(tree, "Free").acceptsMemberWrite).toBe(true);
      expect(tree.allowsDraft).toBe(false);
    });

    it("says nothing about a tree with no marks", () => {
      const tree = new StructTree(plc.TestGlobals.TestComponentC, plcTypes, readOnlyMarks);

      expect(tree.allowsDraft).toBe(true);
      expect(tree.readOnlyNote).toBeUndefined();
    });

    it("refuses a leaf root's write when the mark sits above it", () => {
      const tree = new StructTree(markedBranch.Held.Inner.Value, plcTypes, readOnlyMarks);

      expect(tree.rootMarked).toBe(true);
      expect(tree.leaves[0]?.acceptsMemberWrite).toBe(false);
      expect(tree.leaves[0]?.readOnlyLabel).toBeUndefined();
      expect(tree.readOnlyNote).toContain("this symbol");
    });
  });
});
