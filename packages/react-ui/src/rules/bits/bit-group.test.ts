import { describe, expect, it } from "vitest";

import type { LiveNode } from "../shared/live-node.ts";
import { FakeLiveNode } from "../testing/fake-live-node.ts";
import { BitGroup, type BitSource, LoneBit, MemberRun } from "./bit-group.ts";

function leaf(name: string, typeName: string): LiveNode<unknown> {
  return new FakeLiveNode<unknown>(`Flags.${name}`, typeName);
}

const members = [
  leaf("Bit0", "BIT"),
  leaf("Bit1", "BIT"),
  leaf("Bit2", "BIT"),
  leaf("Separator", "BYTE"),
  leaf("Bit3", "BIT"),
  leaf("Ready", "BOOL"),
  leaf("Done", "BOOL"),
  leaf("Bit4", "BIT"),
];

const flags: BitSource = Object.assign(new FakeLiveNode<object>("Flags", "ST_Flags"), { members });

describe("BitGroup.runsIn", () => {
  const groups = BitGroup.runsIn(flags);

  it("splits the members into runs of one type, ended by any other member", () => {
    const names = groups.map((group) => group.members.map((member) => member.name));

    expect(names).toEqual([["Bit0", "Bit1", "Bit2"], ["Bit3"], ["Ready", "Done"], ["Bit4"]]);
  });

  it("writes a run through its struct and a single member through its own path", () => {
    expect(groups.map((group) => group.constructor)).toEqual([MemberRun, LoneBit, MemberRun, LoneBit]);
    expect(groups[0]?.source.path).toBe("Flags");
    expect(groups[1]?.source.path).toBe("Flags.Bit3");
  });

  it("labels a run by its first path and last member, and its type by count", () => {
    expect(groups[0]?.label).toBe("Flags.Bit0 … Bit2");
    expect(groups[0]?.typeLabel).toBe("3 × BIT");
    expect(groups[2]?.typeLabel).toBe("2 × BOOL");
  });

  it("labels a single member by its path and type", () => {
    expect(groups[3]?.label).toBe("Flags.Bit4");
    expect(groups[3]?.typeLabel).toBe("BIT");
  });
});

describe("MemberRun", () => {
  const [run] = BitGroup.runsIn(flags);
  const live = { Bit0: false, Bit1: true, Bit2: false, Separator: 7, Bit3: true };

  it("reads its cells from the struct value", () => {
    expect(run?.bitsOf(live)).toEqual([false, true, false]);
  });

  it("walks one position after the first TRUE cell and keeps the other members", () => {
    const walked = run?.walkNext(live);

    expect(walked).toEqual({ Bit0: false, Bit1: false, Bit2: true, Separator: 7, Bit3: true });
  });

  it("wraps from the last cell to the first", () => {
    const last = { ...live, Bit1: false, Bit2: true };

    expect(run?.bitsOf(run.walkNext(last))).toEqual([true, false, false]);
  });

  it("starts the walk at the first cell when none is TRUE", () => {
    const clear = { ...live, Bit1: false };

    expect(run?.bitsOf(run.walkNext(clear))).toEqual([true, false, false]);
  });

  it("clears every cell and nothing else", () => {
    expect(run?.allFalse(live)).toEqual({ ...live, Bit1: false });
  });

  it("describes a value by its TRUE cells", () => {
    expect(run?.describe(live)).toBe("Bit1 TRUE, rest FALSE");
    expect(run?.describe({ Bit0: false })).toBe("all FALSE");
    expect(run?.describe({ Bit0: true, Bit1: true, Bit2: true })).toBe("all TRUE");
  });
});

describe("LoneBit", () => {
  const lone = BitGroup.runsIn(flags)[1];

  it("walks to TRUE and clears to FALSE", () => {
    expect(lone?.walkNext(false)).toBe(true);
    expect(lone?.walkNext(true)).toBe(true);
    expect(lone?.allFalse(true)).toBe(false);
  });
});
