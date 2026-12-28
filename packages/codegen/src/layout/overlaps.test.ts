import { describe, expect, it } from "vitest";

import { Leaf, type UnionBranch } from "./leaf-table.ts";
import { findOverlaps } from "./overlaps.ts";

function leaf(path: string, bitOffset: number, bitSize: number, unionBranches: UnionBranch[] = []): Leaf {
  return new Leaf({ path, bitOffset, bitSize, type: "BYTE", unionBranches });
}

function described(leaves: Leaf[]): string[] {
  return findOverlaps(leaves).map(String);
}

describe("findOverlaps", () => {
  it("accepts adjacent leaves", () => {
    expect(described([leaf("GVL.a", 0, 8), leaf("GVL.b", 8, 8), leaf("GVL.c", 16, 1)])).toEqual([]);
  });

  it("reports leaves that share bits, whatever their input order", () => {
    const leaves = [leaf("GVL.b", 4, 8), leaf("GVL.a", 0, 8)];

    expect(described(leaves)).toEqual(["GVL.a [0, 8) overlaps GVL.b [4, 12)"]);
  });

  it("reports a leaf inside a long earlier leaf past its neighbors", () => {
    const leaves = [leaf("GVL.long", 0, 64), leaf("GVL.x", 8, 8), leaf("GVL.y", 40, 8)];

    expect(described(leaves)).toEqual([
      "GVL.long [0, 64) overlaps GVL.x [8, 16)",
      "GVL.long [0, 64) overlaps GVL.y [40, 48)",
    ]);
  });

  it("allows leaves in different members of one union", () => {
    const word = leaf("GVL.u.word", 0, 16, [{ union: "GVL.u", member: "word" }]);
    const low = leaf("GVL.u.bytes[0]", 0, 8, [{ union: "GVL.u", member: "bytes" }]);

    expect(described([word, low])).toEqual([]);
  });

  it("reports leaves in the same member of a union", () => {
    const first = leaf("GVL.u.s.a", 0, 16, [{ union: "GVL.u", member: "s" }]);
    const second = leaf("GVL.u.s.b", 8, 8, [{ union: "GVL.u", member: "s" }]);

    expect(described([first, second])).toEqual(["GVL.u.s.a [0, 16) overlaps GVL.u.s.b [8, 16)"]);
  });

  it("ignores leaves without bits", () => {
    expect(described([leaf("GVL.empty", 0, 0), leaf("GVL.a", 0, 8)])).toEqual([]);
  });
});
