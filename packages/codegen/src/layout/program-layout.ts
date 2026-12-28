import {
  canonicalLine,
  type LayoutEntry,
  LayoutKind,
  type LayoutMember,
  parsePath,
  type ProgramLayout,
  StringEncoding,
  type TypeLayout,
  TypeHasher,
} from "@twincat-ts/protocol";

import { arrayTypeName, hasSymbolAbove, plcTypeName } from "../emit/tree/symbol-tree.ts";
import { primitiveType, TsPrimitive } from "../emit/types/primitive-map.ts";
import { DeclarationKind, TypeExpressions } from "../emit/types/type-expr.ts";
import { type ArrayDim, splitOuterArray } from "../ir/array-dim.ts";
import type { DataType } from "../ir/data-type.ts";
import type { Member } from "../ir/member.ts";
import type { PointerBits, Program } from "../ir/program.ts";
import type { SymbolInstance } from "../ir/symbol-instance.ts";
import { TypeRef } from "../ir/type-ref.ts";

/** Pragma that sets a string member's encoding. */
const encodingPragma = "TcEncoding";

/** `TcEncoding` value that makes a string member UTF-8. */
const utf8Pragma = "utf-8";

/** Length of a `STRING` that states none. */
const defaultStringLength = 80;

const stringSpelling = /^STRING\s*(?:\(\s*(\d+)\s*\))?$/i;

/** The fixed-width type of the same signedness that a pointer-sized type stands for at each pointer width. */
type PlatformBases = Readonly<Record<PointerBits, string>>;

const signedBases: PlatformBases = { 32: "DINT", 64: "LINT" };
const unsignedBases: PlatformBases = { 32: "UDINT", 64: "ULINT" };
const wordBases: PlatformBases = { 32: "DWORD", 64: "LWORD" };

/** Pointer-sized types by upper-case name, matching the set `primitive-map.ts` sizes by the target. */
const platformTypes = new Map<string, PlatformBases>([
  ["XINT", signedBases],
  ["__XINT", signedBases],
  ["UXINT", unsignedBases],
  ["__UXINT", unsignedBases],
  ["XWORD", wordBases],
  ["__XWORD", wordBases],
  ["PVOID", unsignedBases],
]);

/**
 * The layout table of `program`: every type its root symbols reach, keyed and sorted by the name `meta.type.name` spells, and each root symbol's type.
 * Throws when two reachable types share a name but not a layout, or when the `.tmc` leaves a reachable size or offset out.
 */
export function buildProgramLayout(program: Program): ProgramLayout {
  return new LayoutCollector(program).run();
}

/** Walks the root symbols down through every type they hold, collecting one layout per type name. */
class LayoutCollector {
  readonly #program: Program;
  readonly #expressions: TypeExpressions;
  readonly #is64Bit: boolean;
  readonly #layouts = new Map<string, TypeLayout>();
  /** Entries of root symbols typed by a pointer-sized type, kept out of the hashes of every other type. */
  readonly #platformLayouts = new Map<string, TypeLayout>();
  readonly #visited = new Set<DataType>();

  constructor(program: Program) {
    this.#program = program;
    this.#expressions = new TypeExpressions(program);
    this.#is64Bit = program.pointerBits === 64;
  }

  run(): ProgramLayout {
    const names = new Set(this.#program.symbols.map((symbol) => symbol.name));
    const symbols: Record<string, string> = {};
    for (const symbol of this.#program.symbols) {
      if (hasSymbolAbove(parsePath(symbol.name), names)) {
        continue;
      }

      symbols[symbol.name] = this.#root(symbol);
    }

    const entries = [...withHashes(this.#layouts), ...withHashes(this.#platformLayouts)];
    const sorted = entries.toSorted(([left], [right]) => compareText(left, right));
    return { types: Object.fromEntries(sorted), symbols };
  }

  /** The type name of root `symbol`; a pointer-sized type gets an alias of its fixed-width type at the symbol's bit size. */
  #root(symbol: SymbolInstance): string {
    const { type, arrayDims, bitSize } = symbol;
    const bases = platformTypes.get(type.name.toUpperCase());
    const isPlain = arrayDims.length === 0 && !type.isPointer && !type.isReference;
    if (bases === undefined || !isPlain) {
      return this.#value(type, arrayDims, bitSize);
    }

    if (bitSize !== 32 && bitSize !== 64) {
      throw new Error(`${symbol.name} is a ${type.name} of ${String(bitSize)} bits, not 32 or 64.`);
    }

    const layout = { kind: LayoutKind.alias, bitSize, baseType: bases[bitSize] };
    this.#add(type.name, layout, this.#platformLayouts);
    return type.name;
  }

  /** The type name of a value of `ref` with dimensions `dims`, adding the layouts it reaches; `bitSize` is undefined when the `.tmc` gives none. */
  #value(ref: TypeRef, dims: readonly ArrayDim[], bitSize: number | undefined): string {
    if (dims.length > 0) {
      const name = arrayTypeName(ref, dims);
      this.#add(name, this.#arrayLayout(ref, dims, this.#requireBits(bitSize, name)));
      return name;
    }

    if (ref.isPointer || ref.isReference) {
      return this.#pointer(ref, bitSize);
    }

    const dataType = this.#program.resolve(ref);
    if (dataType !== undefined) {
      return this.#dataType(dataType);
    }

    return this.#primitive(ref.name, bitSize);
  }

  #arrayLayout(ref: TypeRef, dims: readonly ArrayDim[], bitSize: number): TypeLayout {
    const { outer, inner } = splitOuterArray(dims);
    const count = outer.reduce((product, dim) => product * dim.elements, 1);
    const elementBitSize = bitSize / count;
    if (!Number.isInteger(elementBitSize)) {
      throw new Error(`${arrayTypeName(ref, dims)} has ${String(bitSize)} bits for ${String(count)} elements.`);
    }

    const elementType = this.#value(ref, inner, elementBitSize);
    const dimensions = outer.map((dim) => ({ lower: dim.lowerBound, length: dim.elements }));
    return { kind: LayoutKind.array, bitSize, elementType, elementBitSize, dimensions };
  }

  #pointer(ref: TypeRef, bitSize: number | undefined): string {
    const name = plcTypeName(ref);
    const target = this.#value(pointee(ref), [], undefined);
    const layout = {
      kind: LayoutKind.pointer,
      bitSize: bitSize ?? this.#requireBits(this.#program.pointerBits, name),
      target,
      reference: ref.isReference,
    };
    this.#add(name, layout);
    return name;
  }

  #primitive(name: string, bitSize: number | undefined): string {
    const primitive = primitiveType(name, this.#program.pointerBits);
    if (primitive === TsPrimitive.string) {
      this.#add(name, stringLayout(name));
      return name;
    }

    if (primitive === undefined && bitSize !== undefined) {
      this.#add(name, { kind: LayoutKind.opaque, bitSize });
    }

    return name;
  }

  #dataType(dataType: DataType): string {
    const name = dataType.name;
    if (this.#visited.has(dataType)) {
      return name;
    }

    this.#visited.add(dataType);
    this.#add(name, this.#dataTypeLayout(dataType));
    return name;
  }

  #dataTypeLayout(dataType: DataType): TypeLayout {
    const bitSize = this.#requireBits(dataType.bitSize, dataType.name);
    switch (this.#expressions.kindOf(dataType)) {
      case DeclarationKind.interface: {
        const kind = dataType.isUnion ? LayoutKind.union : LayoutKind.struct;
        return { kind, bitSize, members: this.#members(dataType) };
      }
      case DeclarationKind.enum: {
        const baseType = dataType.baseType === undefined ? "INT" : this.#value(dataType.baseType, [], bitSize);
        return { kind: LayoutKind.alias, bitSize, baseType };
      }
      case DeclarationKind.alias:
      case DeclarationKind.inline: {
        return this.#aliasLayout(dataType, bitSize);
      }
      case DeclarationKind.opaque: {
        return { kind: LayoutKind.opaque, bitSize };
      }
    }
  }

  /** An array type's layout, or an alias of its base type; TwinCAT ignores a `TcEncoding` pragma on the type. */
  #aliasLayout(dataType: DataType, bitSize: number): TypeLayout {
    const base = this.#requireBase(dataType);
    if (dataType.isArray) {
      return this.#arrayLayout(base, dataType.arrayDims, bitSize);
    }

    return { kind: LayoutKind.alias, bitSize, baseType: this.#value(base, [], bitSize) };
  }

  /** Rows for the members of `dataType`, those of every type it extends first. */
  #members(dataType: DataType): readonly LayoutMember[] {
    const inherited = dataType.extendsType === undefined ? [] : this.#inheritedMembers(dataType.extendsType);
    const own = dataType.members.filter((member) => !member.isStatic).map((member) => this.#memberRow(member, dataType));
    return [...inherited, ...own];
  }

  /** The row of `member`, carrying UTF-8 when its `TcEncoding` pragma says so and it holds Windows-1252 strings. */
  #memberRow(member: Member, owner: DataType): LayoutMember {
    const bitSize = this.#memberBits(member);
    const bitOffset = requireOffset(member, owner);
    const type = this.#value(member.type, member.arrayDims, bitSize);
    const row = { name: member.name, bitOffset, bitSize, type };
    if (!isUtf8(member.properties.get(encodingPragma)) || !this.#holdsPlainString(type)) {
      return row;
    }

    return { ...row, encoding: StringEncoding.utf8 };
  }

  /** Whether `typeName`, through its aliases and array elements, is a Windows-1252 `STRING`, as ADS reports `ADST_STRING`. */
  #holdsPlainString(typeName: string): boolean {
    let layout = this.#layouts.get(typeName);
    while (layout?.kind === LayoutKind.alias || layout?.kind === LayoutKind.array) {
      const held = layout.kind === LayoutKind.alias ? layout.baseType : layout.elementType;
      layout = this.#layouts.get(held);
    }

    return layout?.kind === LayoutKind.string && layout.encoding === StringEncoding.windows1252;
  }

  #inheritedMembers(extendsType: TypeRef): readonly LayoutMember[] {
    const base = this.#program.resolve(extendsType);
    if (base === undefined) {
      throw new Error(`The .tmc does not define the base type ${extendsType.name}.`);
    }

    const layout = this.#layouts.get(this.#dataType(base));
    const isRecord = layout?.kind === LayoutKind.struct || layout?.kind === LayoutKind.union;
    return isRecord ? layout.members : [];
  }

  #memberBits(member: Member): number {
    return this.#is64Bit && member.x64BitSize !== undefined ? member.x64BitSize : member.bitSize;
  }

  /** Records `layout` under `name` in `layouts`; a name met again must have the same layout, or this throws. */
  #add(name: string, layout: TypeLayout, layouts = this.#layouts): void {
    const known = layouts.get(name);
    if (known === undefined) {
      layouts.set(name, layout);
      return;
    }

    if (canonicalLine(known) !== canonicalLine(layout)) {
      throw new Error(`Two types named ${name} are reachable with different layouts.`);
    }
  }

  #requireBase(dataType: DataType): TypeRef {
    if (dataType.baseType === undefined) {
      throw new Error(`${dataType.name} has no base type.`);
    }

    return dataType.baseType;
  }

  #requireBits(bitSize: number | undefined, name: string): number {
    if (bitSize === undefined) {
      throw new Error(`The .tmc gives no bit size for ${name}.`);
    }

    return bitSize;
  }
}

/** The Windows-1252 layout of the string type spelled `name`, such as `STRING(80)`, stored in `n + 1` bytes. */
function stringLayout(name: string): TypeLayout {
  const digits = stringSpelling.exec(name.trim())?.[1];
  const length = digits === undefined ? defaultStringLength : Number(digits);
  return { kind: LayoutKind.string, bitSize: (length + 1) * 8, length, encoding: StringEncoding.windows1252 };
}

/** Whether a `TcEncoding` pragma value names UTF-8, in any case. */
function isUtf8(encoding: string | true | undefined): boolean {
  return typeof encoding === "string" && encoding.toLowerCase() === utf8Pragma;
}

/** Each of `layouts` with its type hash, which folds in the hashes of `layouts` alone. */
function withHashes(layouts: ReadonlyMap<string, TypeLayout>): [string, LayoutEntry][] {
  const hasher = new TypeHasher(Object.fromEntries(layouts));
  return [...layouts].map(([name, layout]) => [name, { ...layout, hash: hasher.hash(name) }]);
}

/** The type `ref` points or refers to: one `POINTER TO` fewer, or the `REFERENCE TO` removed. */
function pointee(ref: TypeRef): TypeRef {
  const { name, guid, namespace } = ref;
  const pointerDepth = ref.isReference ? ref.pointerDepth : ref.pointerDepth - 1;
  return new TypeRef({ name, guid, namespace, pointerDepth, isReference: false });
}

function requireOffset(member: Member, owner: DataType): number {
  if (member.bitOffset === undefined) {
    throw new Error(`${owner.name}.${member.name} is not static but has no BitOffs.`);
  }

  return member.bitOffset;
}

function compareText(left: string, right: string): number {
  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}
