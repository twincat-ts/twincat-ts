import { describe, expect, it } from "vitest";

import { canonicalLine, fnv1a64, TypeHasher } from "./type-hash.ts";
import {
  type AliasLayout,
  LayoutKind,
  StringEncoding,
  type StringLayout,
  type StructLayout,
  type TypeLayout,
} from "./type-layout.ts";

const inner: StructLayout = {
  kind: LayoutKind.struct,
  bitSize: 32,
  members: [
    { name: "bReady", bitOffset: 0, bitSize: 1, type: "BIT" },
    { name: "nCount", bitOffset: 16, bitSize: 16, type: "INT" },
  ],
};

const name: StringLayout = { kind: LayoutKind.string, bitSize: 64, length: 7, encoding: StringEncoding.windows1252 };

const mode: AliasLayout = { kind: LayoutKind.alias, bitSize: 16, baseType: "INT" };

const types: Record<string, TypeLayout> = {
  ST_Inner: inner,
  ST_Middle: {
    kind: LayoutKind.struct,
    bitSize: 96,
    members: [
      { name: "stInner", bitOffset: 0, bitSize: 32, type: "ST_Inner" },
      { name: "sName", bitOffset: 32, bitSize: 64, type: "STRING(7)" },
    ],
  },
  "ARRAY [1..2] OF ST_Middle": {
    kind: LayoutKind.array,
    bitSize: 192,
    elementType: "ST_Middle",
    elementBitSize: 96,
    dimensions: [{ lower: 1, length: 2 }],
  },
  ST_Outer: {
    kind: LayoutKind.struct,
    bitSize: 192,
    members: [{ name: "aMiddle", bitOffset: 0, bitSize: 192, type: "ARRAY [1..2] OF ST_Middle" }],
  },
  "STRING(7)": name,
  E_Mode: mode,
};

function hashAll(layouts: Readonly<Record<string, TypeLayout>>): Record<string, string> {
  const hasher = new TypeHasher(layouts);
  const names = Object.keys(layouts);
  return Object.fromEntries(names.map((name) => [name, hasher.hash(name)]));
}

describe("fnv1a64", () => {
  it.each([
    ["", "cbf29ce484222325"],
    ["a", "af63dc4c8601ec8c"],
    ["foobar", "85944171f73967e8"],
  ])("hashes %j", (text, hash) => {
    expect(fnv1a64(text)).toBe(hash);
  });
});

describe("canonicalLine", () => {
  it("lists the kind, bit size and each member's name, bit offset, bit size and type", () => {
    expect(canonicalLine(inner)).toBe('["struct",32,[["bReady",0,1,"BIT"],["nCount",16,16,"INT"]]]');
  });

  it("adds a member's encoding to its row only when the member sets one", () => {
    const tagged: StructLayout = {
      kind: LayoutKind.struct,
      bitSize: 64,
      members: [{ name: "sName", bitOffset: 0, bitSize: 64, type: "STRING(7)", encoding: StringEncoding.utf8 }],
    };

    expect(canonicalLine(tagged)).toBe('["struct",64,[["sName",0,64,"STRING(7)","utf-8"]]]');
  });
});

describe("TypeHasher", () => {
  const baseline = hashAll(types);

  it("pins the canonical form and the held types' hashes after it", () => {
    expect(baseline.ST_Inner).toBe("0c70b8ed82f41754");
    expect(baseline.ST_Outer).toBe("9f37fc990c93bda4");
  });

  it("changes every holding type when a nested type changes", () => {
    const moved: StructLayout = {
      ...inner,
      members: [...inner.members.slice(0, 1), { name: "nCount", bitOffset: 8, bitSize: 16, type: "INT" }],
    };

    const changed = hashAll({ ...types, ST_Inner: moved });

    for (const name of ["ST_Inner", "ST_Middle", "ARRAY [1..2] OF ST_Middle", "ST_Outer"]) {
      expect(changed[name]).not.toBe(baseline[name]);
    }

    expect(changed["STRING(7)"]).toBe(baseline["STRING(7)"]);
  });

  it("ignores comments, pragmas and any other property", () => {
    const annotated = {
      ...inner,
      comment: "Ready flag and counter.",
      attributes: { hmiEditable: true, pack_mode: "1" },
      members: inner.members.map((member) => ({ ...member, comment: "A member." })),
    };

    const changed = hashAll({ ...types, ST_Inner: annotated });

    expect(changed).toEqual(baseline);
  });

  it("changes when the TcEncoding changes a string's encoding", () => {
    const utf8: StringLayout = { ...name, encoding: StringEncoding.utf8 };

    const changed = hashAll({ ...types, "STRING(7)": utf8 });

    expect(changed["STRING(7)"]).not.toBe(baseline["STRING(7)"]);
    expect(changed.ST_Outer).not.toBe(baseline.ST_Outer);
  });

  it("changes the holding types when a member's TcEncoding sets its string's encoding", () => {
    const middle = types.ST_Middle as StructLayout;
    const members = middle.members.map((member) =>
      member.name === "sName" ? { ...member, encoding: StringEncoding.utf8 } : member,
    );

    const changed = hashAll({ ...types, ST_Middle: { ...middle, members } });

    expect(changed.ST_Middle).not.toBe(baseline.ST_Middle);
    expect(changed.ST_Outer).not.toBe(baseline.ST_Outer);
    expect(changed["STRING(7)"]).toBe(baseline["STRING(7)"]);
  });

  it("leaves enum value names out", () => {
    const named = { ...mode, values: { Idle: 0, Run: 1 } };

    expect(hashAll({ ...types, E_Mode: named }).E_Mode).toBe(baseline.E_Mode);
  });

  it("hashes an array of an alias as the array of its base, and every type that holds it alike", () => {
    const speeds = { kind: LayoutKind.array, bitSize: 192, elementBitSize: 64, dimensions: [{ lower: 1, length: 3 }] } as const;
    const holder = (type: string): StructLayout => ({
      kind: LayoutKind.struct,
      bitSize: 192,
      members: [{ name: "Speeds", bitOffset: 0, bitSize: 192, type }],
    });
    const aliased = new TypeHasher({
      T_Speed: { kind: LayoutKind.alias, bitSize: 64, baseType: "LREAL" },
      "ARRAY [1..3] OF T_Speed": { ...speeds, elementType: "T_Speed" },
      Holder: holder("ARRAY [1..3] OF T_Speed"),
    });
    const plain = new TypeHasher({
      "ARRAY [1..3] OF LREAL": { ...speeds, elementType: "LREAL" },
      Holder: holder("ARRAY [1..3] OF LREAL"),
    });

    expect(aliased.spelling("ARRAY [1..3] OF T_Speed")).toBe("ARRAY [1..3] OF LREAL");
    expect(aliased.hash("ARRAY [1..3] OF T_Speed")).toBe(plain.hash("ARRAY [1..3] OF LREAL"));
    expect(aliased.hash("Holder")).toBe(plain.hash("Holder"));
  });

  it("spells a nested array and a string alias by what they stand on, and leaves other names alone", () => {
    const names = { kind: LayoutKind.array, bitSize: 128, elementBitSize: 64, dimensions: [{ lower: -1, length: 2 }], elementType: "T_Name" } as const;
    const nested = { kind: LayoutKind.array, bitSize: 256, elementBitSize: 128, dimensions: [{ lower: 0, length: 2 }], elementType: "ARRAY [-1..0] OF T_Name" } as const;
    const hasher = new TypeHasher({ ...types, T_Name: name, "ARRAY [-1..0] OF T_Name": names, "ARRAY [0..1] OF ARRAY [-1..0] OF T_Name": nested });

    expect(hasher.spelling("ARRAY [0..1] OF ARRAY [-1..0] OF T_Name")).toBe("ARRAY [0..1] OF ARRAY [-1..0] OF STRING(7)");
    expect(hasher.spelling("ARRAY [1..2] OF ST_Middle")).toBe("ARRAY [1..2] OF ST_Middle");
    expect(hasher.spelling("T_Name")).toBe("T_Name");
  });

  it("follows a pointer by its target's name only", () => {
    const node: StructLayout = {
      kind: LayoutKind.struct,
      bitSize: 128,
      members: [
        { name: "pNext", bitOffset: 0, bitSize: 64, type: "POINTER TO ST_Node" },
        { name: "rInner", bitOffset: 64, bitSize: 64, type: "REFERENCE TO ST_Inner" },
      ],
    };

    const linked: Record<string, TypeLayout> = {
      ...types,
      ST_Node: node,
      "POINTER TO ST_Node": { kind: LayoutKind.pointer, bitSize: 64, target: "ST_Node", reference: false },
      "REFERENCE TO ST_Inner": { kind: LayoutKind.pointer, bitSize: 64, target: "ST_Inner", reference: true },
    };

    const before = hashAll(linked);
    const after = hashAll({ ...linked, ST_Inner: { ...inner, bitSize: 64 } });

    expect(after.ST_Node).toBe(before.ST_Node);
  });

  it("rejects a type that holds itself by value", () => {
    const loop: StructLayout = {
      kind: LayoutKind.struct,
      bitSize: 32,
      members: [{ name: "stSelf", bitOffset: 0, bitSize: 32, type: "ST_Loop" }],
    };

    const hasher = new TypeHasher({ ST_Loop: loop });

    expect(() => hasher.hash("ST_Loop")).toThrow(RangeError);
  });

  it("rejects a name with no layout", () => {
    const hasher = new TypeHasher(types);

    expect(() => hasher.hash("INT")).toThrow(RangeError);
    expect(() => hasher.hash("constructor")).toThrow(RangeError);
  });
});
