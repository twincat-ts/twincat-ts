import { readFileSync } from "node:fs";

import {
  formatPath,
  type LayoutEntry,
  LayoutKind,
  parsePath,
  type PathSegment,
  type ProgramLayout,
  TypeHasher,
} from "@twincat-ts/protocol";
import { describe, expect, it } from "vitest";

import { ArrayDim } from "../ir/array-dim.ts";
import { DataType } from "../ir/data-type.ts";
import { Member } from "../ir/member.ts";
import { Program } from "../ir/program.ts";
import { SymbolInstance } from "../ir/symbol-instance.ts";
import { TypeRef } from "../ir/type-ref.ts";
import { flattenProgram } from "./flatten.ts";
import { Leaf } from "./leaf-table.ts";
import { buildProgramLayout } from "./program-layout.ts";

const examplePlc = Program.fromTmc(readFileSync(new URL("../../fixtures/example-plc.tmc", import.meta.url), "utf8"));
const layout = buildProgramLayout(examplePlc);

function ref(name: string, fields: Partial<ConstructorParameters<typeof TypeRef>[0]> = {}): TypeRef {
  return new TypeRef({ name, guid: undefined, namespace: undefined, pointerDepth: 0, isReference: false, ...fields });
}

function dataType(name: string, fields: Partial<ConstructorParameters<typeof DataType>[0]> = {}): DataType {
  return new DataType({
    name,
    guid: undefined,
    namespace: undefined,
    bitSize: undefined,
    baseType: undefined,
    extendsType: undefined,
    arrayDims: [],
    members: [],
    enumValues: [],
    comment: undefined,
    properties: new Map(),
    ...fields,
  });
}

function member(name: string, type: TypeRef, bitOffset: number, bitSize: number): Member {
  return new Member({
    name,
    type,
    bitSize,
    x64BitSize: undefined,
    bitOffset,
    isStatic: false,
    arrayDims: [],
    comment: undefined,
    properties: new Map(),
  });
}

const utf8Pragma = new Map<string, string | true>([["TcEncoding", "UTF-8"]]);

/** A member declared with `{attribute 'TcEncoding' := 'UTF-8'}`, an array when `arrayDims` lists dimensions. */
function utf8Member(name: string, type: TypeRef, bitOffset: number, bitSize: number, arrayDims: readonly ArrayDim[] = []): Member {
  return new Member({
    name,
    type,
    bitSize,
    x64BitSize: undefined,
    bitOffset,
    isStatic: false,
    arrayDims,
    comment: undefined,
    properties: utf8Pragma,
  });
}

function symbol(name: string, type: TypeRef, bitSize: number): SymbolInstance {
  return new SymbolInstance({
    name,
    type,
    bitSize,
    bitOffset: 0,
    arrayDims: [],
    comment: undefined,
    properties: new Map(),
  });
}

function entry(table: ProgramLayout, name: string): LayoutEntry {
  const found = Object.hasOwn(table.types, name) ? table.types[name] : undefined;
  if (found === undefined) {
    throw new Error(`The layout has no ${name}.`);
  }

  return found;
}

/** Expands a layout from its root symbols into leaf-table lines, the way the gateway's codec walks it. */
class LayoutExpander {
  readonly #layout: ProgramLayout;
  readonly #lines: string[] = [];

  constructor(table: ProgramLayout) {
    this.#layout = table;
  }

  /** One sorted line per leaf below the root symbols, placed at each root's offset in `program`. */
  leafLines(program: Program): string[] {
    for (const [path, type] of Object.entries(this.#layout.symbols)) {
      const root = program.symbols.find((candidate) => candidate.name === path);
      if (root === undefined) {
        throw new Error(`The program has no symbol ${path}.`);
      }

      this.#expand(parsePath(path), root.bitOffset, root.bitSize, type);
    }

    return this.#lines.toSorted();
  }

  #expand(segments: readonly PathSegment[], bitOffset: number, bitSize: number, type: string): void {
    const found = Object.hasOwn(this.#layout.types, type) ? this.#layout.types[type] : undefined;
    switch (found?.kind) {
      case LayoutKind.struct:
      case LayoutKind.union: {
        for (const row of found.members) {
          this.#expand([...segments, row.name], bitOffset + row.bitOffset, row.bitSize, row.type);
        }

        return;
      }
      case LayoutKind.array: {
        for (const [position, indices] of indexTuples(found.dimensions).entries()) {
          const offset = bitOffset + position * found.elementBitSize;
          this.#expand([...segments, indices], offset, found.elementBitSize, found.elementType);
        }

        return;
      }
      case LayoutKind.alias: {
        const base = this.#layout.types[found.baseType]?.kind;
        const structured: readonly LayoutKind[] = [LayoutKind.alias, LayoutKind.struct, LayoutKind.union, LayoutKind.array];
        if (base !== undefined && structured.includes(base)) {
          this.#expand(segments, bitOffset, bitSize, found.baseType);
          return;
        }

        break;
      }
      default: {
        break;
      }
    }

    const leaf = new Leaf({ path: formatPath(segments), bitOffset, bitSize, type, unionBranches: [] });
    this.#lines.push(leaf.toString());
  }
}

/** Non-elementary type names the example PLC's data-type upload spells, as declaration names, base types and member types. */
const recordedAdsNames = [
  "STRING(20)",
  "T_Utf8Name",
  "ST_Strings",
  "STRING(32)",
  "T_Name",
  "T_Speed",
  "T_Percent",
  "INT (0..100)",
  "USINT (1..6)",
  "T_Vector3",
  "E_Mode",
  "E_LargeCode",
  "ST_Aliases",
  "ARRAY [1..3] OF T_Speed",
  "ARRAY [0..2] OF ARRAY [0..3] OF INT",
  "ARRAY [0..3] OF INT",
  "ARRAY [1..2,-1..1,3..4] OF INT",
  "ST_Bits",
  "U_Register",
  "ARRAY [0..3] OF BYTE",
  "ARRAY [0..1] OF WORD",
  "ST_ComponentF",
  "POINTER TO ST_ComponentB",
  "REFERENCE TO ST_ComponentB",
  "ST_ComponentB",
  "ST_ComponentA",
  "FB_LinearAxis",
  "Tc2_MC2.AXIS_REF",
  "MC.PLCTONC_AXIS_REF",
  "MC.NCTOPLC_AXIS_REF",
  "MC.PLCTONC_AXIS_REF_CTRL",
  "Tc2_MC2.ST_AdsAddress",
  "Tc2_MC2.ST_AxisStatus",
  "Tc2_MC2.ST_DriveAddress",
  "Tc2_MC2._InternalAxisRefData",
  "ARRAY [0..127] OF DWORD",
  "ITComObjectServer",
];

/** A library namespace qualifier, such as `Tc2_MC2.` in `Tc2_MC2.AXIS_REF`, as the gateway joins it away. */
const namespaceQualifier = /\b[A-Za-z_]\w*\./g;

function withoutNamespace(name: string): string {
  return name.replace(namespaceQualifier, "");
}

/** The type names `layout` refers to: member types, base type, element type or pointer target. */
function referencedNames(layout: LayoutEntry): string[] {
  switch (layout.kind) {
    case LayoutKind.struct:
    case LayoutKind.union: {
      return layout.members.map((row) => row.type);
    }
    case LayoutKind.array: {
      return [layout.elementType];
    }
    case LayoutKind.alias: {
      return [layout.baseType];
    }
    case LayoutKind.pointer: {
      return [layout.target];
    }
    case LayoutKind.string:
    case LayoutKind.opaque: {
      return [];
    }
  }
}

/** Every index tuple of `dimensions` in memory order: the right-most index changes fastest. */
function indexTuples(dimensions: readonly { lower: number; length: number }[]): number[][] {
  let tuples: number[][] = [[]];
  for (const { lower, length } of dimensions) {
    const indices = Array.from({ length }, (_, step) => lower + step);
    tuples = tuples.flatMap((prefix) => indices.map((index) => [...prefix, index]));
  }

  return tuples;
}

describe("buildProgramLayout on the example PLC", () => {
  it("expands from the root symbols into exactly the leaf table, leaf for leaf", () => {
    const expanded = new LayoutExpander(layout).leafLines(examplePlc);
    const flattened = flattenProgram(examplePlc).leaves.map((leaf) => leaf.toString());

    expect(expanded).toEqual(flattened.toSorted());
  });

  it("maps each root symbol to its type, leaving out symbols inside another", () => {
    expect(layout.symbols["MAIN.i"]).toBe("UDINT");
    expect(layout.symbols["TestGlobals.TestUnion"]).toBe("U_Register");
    expect(layout.symbols["MAIN.Registers"]).toBe("ARRAY [0..1] OF U_Register");
    expect(layout.symbols["MAIN.CycleReference"]).toBe("REFERENCE TO UDINT");
    expect(Object.hasOwn(layout.symbols, "MAIN.X.Axis.NcToPlc")).toBe(false);
  });

  it("lays a union out as overlapping member rows", () => {
    const union = entry(layout, "U_Register");

    expect(union.kind).toBe(LayoutKind.union);
    expect(union.kind === LayoutKind.union && union.members.map((row) => [row.name, row.bitOffset])).toEqual([
      ["Low", 0],
      ["Raw", 0],
      ["Value", 0],
      ["Bytes", 0],
      ["Words", 0],
    ]);
  });

  it("points a pointer at its target, which gets an entry too, and flags a reference", () => {
    expect(entry(layout, "POINTER TO ST_ComponentD")).toMatchObject({ bitSize: 64, target: "ST_ComponentD", reference: false });
    expect(entry(layout, "REFERENCE TO ST_ComponentB")).toMatchObject({ bitSize: 64, target: "ST_ComponentB", reference: true });
    expect(entry(layout, "ST_ComponentD").kind).toBe(LayoutKind.struct);
    expect(entry(layout, "POINTER TO STRING(80)")).toMatchObject({ target: "STRING(80)" });
    expect(entry(layout, "STRING(80)").kind).toBe(LayoutKind.string);
  });

  it("keys strings and inline subranges by the name the .tmc spells", () => {
    expect(entry(layout, "STRING(40)")).toMatchObject({ kind: "string", bitSize: 328, length: 40, encoding: "windows-1252" });
    expect(entry(layout, "INT (0..100)")).toMatchObject({ kind: "alias", bitSize: 16, baseType: "INT" });
    expect(entry(layout, "T_Percent")).toMatchObject({ kind: "alias", baseType: "INT (0..100)" });
  });

  it("marks the UTF-8 member of ST_Strings and leaves the UTF-8 alias Windows-1252", () => {
    const strings = entry(layout, "ST_Strings");
    const rows = strings.kind === LayoutKind.struct ? strings.members : [];

    expect(rows.find((row) => row.name === "Utf8Member")).toEqual({
      name: "Utf8Member",
      bitOffset: 11632,
      bitSize: 168,
      type: "STRING(20)",
      encoding: "utf-8",
    });
    expect(rows.find((row) => row.name === "Utf8Alias")).toEqual({ name: "Utf8Alias", bitOffset: 11464, bitSize: 168, type: "T_Utf8Name" });
    expect(entry(layout, "T_Utf8Name")).toMatchObject({ kind: "alias", bitSize: 168, baseType: "STRING(20)" });
  });

  it("steps an array of arrays one level at a time", () => {
    const outer = entry(layout, "ARRAY [-1..1] OF ARRAY [1..2] OF WORD");

    expect(outer).toMatchObject({ elementType: "ARRAY [1..2] OF WORD", elementBitSize: 32, dimensions: [{ lower: -1, length: 3 }] });
    expect(entry(layout, "ARRAY [1..2] OF WORD")).toMatchObject({ elementType: "WORD", elementBitSize: 16 });
  });

  it("gives a type the .tmc does not define a bit-size-only opaque entry", () => {
    expect(entry(layout, "ITComObjectServer")).toEqual({ kind: "opaque", bitSize: 64, hash: expect.any(String) as string });
  });

  it("keeps the duplicate type name the symbols reach, without a conflict", () => {
    const opMode = entry(layout, "NCTOPLC_AXIS_REF_OPMODE");

    expect(opMode.kind === LayoutKind.struct && opMode.members).toHaveLength(19);
  });

  it("keys every non-elementary type name the PLC's data-type upload records", () => {
    const keys = new Set(Object.keys(layout.types));
    const missing = recordedAdsNames.map(withoutNamespace).filter((name) => !keys.has(name));

    expect(missing).toEqual([]);
  });

  it("spells no key, member type or symbol type with a namespace", () => {
    const referenced = Object.values(layout.types).flatMap(referencedNames);
    const names = [...Object.keys(layout.types), ...referenced, ...Object.values(layout.symbols)];

    expect(names.filter((name) => withoutNamespace(name) !== name)).toEqual([]);
  });

  it("carries the type hash of every entry, and sorts entries by name", () => {
    const names = Object.keys(layout.types);
    const hasher = new TypeHasher(layout.types);

    expect(names).toEqual(names.toSorted());
    expect(names.every((name) => entry(layout, name).hash === hasher.hash(name))).toBe(true);
  });
});

describe("buildProgramLayout", () => {
  it("lists inherited members first, at the offsets the .tmc gives", () => {
    const base = dataType("ST_Base", { bitSize: 16, members: [member("a", ref("INT"), 0, 16)] });
    const derived = dataType("ST_Derived", {
      bitSize: 32,
      extendsType: ref("ST_Base"),
      members: [member("b", ref("INT"), 16, 16)],
    });
    const table = buildProgramLayout(new Program([base, derived], [symbol("MAIN.d", ref("ST_Derived"), 32)]));

    expect(entry(table, "ST_Derived")).toMatchObject({
      members: [
        { name: "a", bitOffset: 0, bitSize: 16, type: "INT" },
        { name: "b", bitOffset: 16, bitSize: 16, type: "INT" },
      ],
    });
    expect(entry(table, "ST_Base").kind).toBe(LayoutKind.struct);
  });

  it("follows a pointer to its own type without looping", () => {
    const node = dataType("ST_Node", { bitSize: 64, members: [member("next", ref("ST_Node", { pointerDepth: 1 }), 0, 64)] });
    const table = buildProgramLayout(new Program([node], [symbol("MAIN.head", ref("ST_Node"), 64)], "TwinCAT OS (x64)"));

    expect(Object.keys(table.types)).toEqual(["POINTER TO ST_Node", "ST_Node"]);
  });

  it("sizes a pointer to a pointer by the target's pointer width", () => {
    const pointer = ref("INT", { pointerDepth: 2 });
    const table = buildProgramLayout(new Program([], [symbol("MAIN.p", pointer, 32)], "TwinCAT RT (x86)"));

    expect(entry(table, "POINTER TO POINTER TO INT")).toMatchObject({ bitSize: 32, target: "POINTER TO INT" });
    expect(entry(table, "POINTER TO INT")).toMatchObject({ bitSize: 32, target: "INT" });
  });

  it.each([
    [32, "TwinCAT RT (x86)", "DINT"],
    [64, "TwinCAT OS (x64)", "LINT"],
  ] as const)("gives a %i-bit root XINT symbol an alias entry that no holder's hash folds in", (bits, platform, base) => {
    const holder = dataType("ST_Holder", { bitSize: bits, members: [member("x", ref("XINT"), 0, bits)] });
    const held = symbol("MAIN.h", ref("ST_Holder"), bits);
    const alone = buildProgramLayout(new Program([holder], [held], platform));
    const table = buildProgramLayout(new Program([holder], [held, symbol("MAIN.x", ref("XINT"), bits)], platform));

    expect(table.symbols["MAIN.x"]).toBe("XINT");
    expect(entry(table, "XINT")).toMatchObject({ kind: "alias", bitSize: bits, baseType: base });
    expect(entry(table, "ST_Holder").hash).toBe(entry(alone, "ST_Holder").hash);
    expect(new TypeHasher(table.types).hash("ST_Holder")).not.toBe(entry(table, "ST_Holder").hash);
  });

  it.each([
    ["UXINT", 64, "ULINT"],
    ["XWORD", 64, "LWORD"],
    ["PVOID", 64, "ULINT"],
    ["__XINT", 64, "LINT"],
    ["__UXINT", 32, "UDINT"],
    ["__XWORD", 32, "DWORD"],
    ["PVOID", 32, "UDINT"],
  ] as const)("aliases a root %s of %i bits to %s", (name, bits, base) => {
    const table = buildProgramLayout(new Program([], [symbol("MAIN.p", ref(name), bits)]));

    expect(entry(table, name)).toMatchObject({ kind: "alias", bitSize: bits, baseType: base });
  });

  it("throws for a root pointer-sized symbol that is neither 32 nor 64 bits", () => {
    expect(() => buildProgramLayout(new Program([], [symbol("MAIN.p", ref("XINT"), 16)]))).toThrow(
      "MAIN.p is a XINT of 16 bits, not 32 or 64.",
    );
  });

  it("keeps a string alias marked UTF-8 an alias of its Windows-1252 string, as TwinCAT ignores the pragma there", () => {
    const text = dataType("T_Text", { bitSize: 88, baseType: ref("STRING(10)"), properties: utf8Pragma });
    const table = buildProgramLayout(new Program([text], [symbol("MAIN.t", ref("T_Text"), 88)]));

    expect(entry(table, "T_Text")).toMatchObject({ kind: "alias", baseType: "STRING(10)" });
    expect(entry(table, "STRING(10)")).toMatchObject({ encoding: "windows-1252" });
  });

  it("marks a member UTF-8 when its pragma says so and it holds strings, through aliases and arrays", () => {
    const name = dataType("T_Name", { bitSize: 88, baseType: ref("STRING(10)") });
    const holder = dataType("ST_Holder", {
      bitSize: 456,
      members: [
        utf8Member("text", ref("STRING(10)"), 0, 88),
        utf8Member("alias", ref("T_Name"), 88, 88),
        utf8Member("names", ref("STRING(10)"), 176, 176, [new ArrayDim(0, 2)]),
        utf8Member("count", ref("INT"), 352, 16),
        member("plain", ref("STRING(10)"), 368, 88),
      ],
    });
    const table = buildProgramLayout(new Program([name, holder], [symbol("MAIN.h", ref("ST_Holder"), 456)]));
    const rows = entry(table, "ST_Holder");

    expect(rows.kind === LayoutKind.struct && rows.members.map((row) => [row.name, row.encoding])).toEqual([
      ["text", "utf-8"],
      ["alias", "utf-8"],
      ["names", "utf-8"],
      ["count", undefined],
      ["plain", undefined],
    ]);
    expect(entry(table, "STRING(10)")).toMatchObject({ encoding: "windows-1252" });
  });

  it("lays an inline array out under the name meta.type.name spells", () => {
    const array = new SymbolInstance({
      name: "MAIN.grid",
      type: ref("INT"),
      bitSize: 96,
      bitOffset: 0,
      arrayDims: [new ArrayDim(1, 2), new ArrayDim(0, 3)],
      comment: undefined,
      properties: new Map(),
    });
    const table = buildProgramLayout(new Program([], [array]));

    expect(table.symbols["MAIN.grid"]).toBe("ARRAY [1..2,0..2] OF INT");
    expect(entry(table, "ARRAY [1..2,0..2] OF INT")).toMatchObject({
      elementType: "INT",
      elementBitSize: 16,
      dimensions: [
        { lower: 1, length: 2 },
        { lower: 0, length: 3 },
      ],
    });
  });

  it("throws when two reachable types share a name but not a layout", () => {
    const first = dataType("ST_Twin", { guid: "{1}", bitSize: 16, members: [member("a", ref("INT"), 0, 16)] });
    const second = dataType("ST_Twin", { guid: "{2}", bitSize: 16, members: [member("b", ref("INT"), 0, 16)] });
    const symbols = [symbol("MAIN.x", ref("ST_Twin", { guid: "{1}" }), 16), symbol("MAIN.y", ref("ST_Twin", { guid: "{2}" }), 16)];

    expect(() => buildProgramLayout(new Program([first, second], symbols))).toThrow(
      "Two types named ST_Twin are reachable with different layouts.",
    );
  });

  it("throws when a reachable type has no bit size", () => {
    const sizeless = dataType("ST_Sizeless", { members: [member("a", ref("INT"), 0, 16)] });

    expect(() => buildProgramLayout(new Program([sizeless], [symbol("MAIN.s", ref("ST_Sizeless"), 16)]))).toThrow(
      "The .tmc gives no bit size for ST_Sizeless.",
    );
  });
});
