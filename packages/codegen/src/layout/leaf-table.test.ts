import { describe, expect, it } from "vitest";

import { Leaf, LeafTable, type UnionBranch } from "./leaf-table.ts";

function leaf(path: string, bitOffset: number, bitSize: number, unionBranches: UnionBranch[] = []): Leaf {
  return new Leaf({ path, bitOffset, bitSize, type: "UINT", unionBranches });
}

describe("Leaf", () => {
  it("ends one past its last bit", () => {
    expect(leaf("GVL.n", 32, 16).bitEnd).toBe(48);
  });

  it("shares a union only with a leaf under a different member of it", () => {
    const word = leaf("GVL.u.word", 0, 16, [{ union: "GVL.u", member: "word" }]);
    const low = leaf("GVL.u.bytes[0]", 0, 8, [{ union: "GVL.u", member: "bytes" }]);
    const high = leaf("GVL.u.bytes[1]", 8, 8, [{ union: "GVL.u", member: "bytes" }]);
    const outside = leaf("GVL.n", 0, 16);

    expect(word.sharesUnionWith(low)).toBe(true);
    expect(low.sharesUnionWith(high)).toBe(false);
    expect(word.sharesUnionWith(outside)).toBe(false);
  });

  it("formats one aligned snapshot line", () => {
    expect(leaf("GVL.n", 32, 16).toString()).toBe("        32     16  GVL.n: UINT");
  });
});

describe("LeafTable", () => {
  it("keeps leaves in insertion order", () => {
    const table = new LeafTable();
    table.add(leaf("GVL.b", 16, 16));
    table.add(leaf("GVL.a", 0, 16));

    expect(table.leaves.map((each) => each.path)).toEqual(["GVL.b", "GVL.a"]);
    expect(table.size).toBe(2);
    expect(table.get("GVL.a")?.bitOffset).toBe(0);
  });

  it("keeps one leaf when a path repeats with the same layout", () => {
    const table = new LeafTable();
    table.add(leaf("MAIN.fb.n", 64, 16));
    table.add(leaf("MAIN.fb.n", 64, 16));

    expect(table.size).toBe(1);
  });

  it("throws when a path repeats with a different layout", () => {
    const table = new LeafTable();
    table.add(leaf("MAIN.fb.n", 64, 16));

    expect(() => {
      table.add(leaf("MAIN.fb.n", 80, 16));
    }).toThrow(/MAIN\.fb\.n is placed twice/);
  });

  it("reports overlapping leaves", () => {
    const table = new LeafTable();
    table.add(leaf("GVL.a", 0, 16));
    table.add(leaf("GVL.b", 8, 16));

    expect(table.overlaps().map(String)).toEqual(["GVL.a [0, 16) overlaps GVL.b [8, 24)"]);
  });

  it("renders one line per leaf", () => {
    const table = new LeafTable();
    table.add(leaf("GVL.a", 0, 16));
    table.add(leaf("GVL.b", 16, 16));

    expect(table.toText().split("\n")).toHaveLength(2);
  });
});
