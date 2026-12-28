import {
  type ArrayLayout,
  formatPath,
  LayoutKind,
  type LayoutMember,
  type PathSegment,
  parsePath,
  type ProgramLayout,
  type StringEncoding,
  type TypeLayout,
} from "@twincat-ts/protocol";

import { type BaseCoder, baseCoders, CodecError } from "./base-coders.ts";

/** A type with a layout entry, at the size its holding row gives it. */
export interface EntryType {
  readonly name: string;
  /** [bit] Size of the type. */
  readonly bitSize: number;
  readonly layout: TypeLayout;
  readonly coder?: undefined;
  /** Encoding a member's `TcEncoding` pragma gives the strings this type holds, in place of their own. */
  readonly encoding?: StringEncoding;
}

/** A base type such as `INT`, at the size its holding row gives it. */
export interface BaseType {
  readonly name: string;
  /** [bit] Size of the type. */
  readonly bitSize: number;
  readonly layout?: undefined;
  readonly coder: BaseCoder;
  readonly encoding?: undefined;
}

/** A PLC type at one place in a layout. */
export type PlacedType = EntryType | BaseType;

/** A symbol path resolved to the type its bytes hold. */
export interface ResolvedPath {
  /** The symbol path, as a variable handle names it. */
  readonly path: string;
  readonly type: PlacedType;
  /** [B] Size of the bytes a handle on the path reads. */
  readonly byteSize: number;
}

/** Where a write lands: the variable path written, and the value's place inside its bytes. */
export interface WriteTarget extends ResolvedPath {
  /** The type the written value encodes as. */
  readonly valueType: PlacedType;
  /** [bit] Offset of the value inside the written bytes. */
  readonly valueBitOffset: number;
}

/** The first union a path passes through, which a write widens to. */
interface UnionMark {
  /** Number of path segments up to and including the union. */
  readonly depth: number;
  readonly type: PlacedType;
  /** [bit] Offset of the union inside the handle's bytes. */
  readonly bitOffset: number;
}

/** A walk from a root symbol to the type one path names. */
interface Walk {
  readonly segments: readonly PathSegment[];
  readonly type: PlacedType;
  /** [bit] Offset of the type inside the handle's bytes. */
  readonly bitOffset: number;
  readonly union: UnionMark | undefined;
}

/** The layout table: resolves symbol paths to their types through members, indices and references. */
export class LayoutTable {
  readonly #program: ProgramLayout;

  constructor(program: ProgramLayout) {
    this.#program = program;
  }

  /** The type and byte size at `path`; a `REFERENCE TO` resolves to its target. */
  resolve(path: string): ResolvedPath {
    const walk = this.#walk(path);
    return { path, type: walk.type, byteSize: byteSize(walk.type) };
  }

  /** The variable path a write to `path` covers: the path itself, or the union it is a member of. */
  writeTarget(path: string): WriteTarget {
    const walk = this.#walk(path);
    if (walk.union === undefined) {
      return { path, type: walk.type, byteSize: byteSize(walk.type), valueType: walk.type, valueBitOffset: 0 };
    }

    const unionPath = formatPath(walk.segments.slice(0, walk.union.depth));
    return {
      path: unionPath,
      type: walk.union.type,
      byteSize: byteSize(walk.union.type),
      valueType: walk.type,
      valueBitOffset: walk.bitOffset - walk.union.bitOffset,
    };
  }

  /** The type `name` names, at `bitSize` or its own size; throws a `CodecError` naming `path` when unknown. */
  type(name: string, bitSize: number | undefined, path: string): PlacedType {
    if (Object.hasOwn(this.#program.types, name)) {
      const layout = this.#program.types[name];
      if (layout !== undefined) {
        return { name, bitSize: bitSize ?? layout.bitSize, layout };
      }
    }

    const coder = baseCoders.get(name);
    if (coder === undefined) {
      throw new CodecError(path, `the layout table has no type ${name}.`);
    }

    const size = bitSize ?? coder.bitSize;
    if (size === undefined) {
      throw new CodecError(path, `the size of ${name} comes from its holding type, and this path has none.`);
    }

    return { name, bitSize: size, coder };
  }

  /** The type of member `row`, carrying the encoding the row sets. */
  member(row: LayoutMember, path: string): PlacedType {
    return withEncoding(this.type(row.type, row.bitSize, path), row.encoding);
  }

  /** The element type of `array`, whose layout is `layout`, carrying the array's encoding. */
  element(array: PlacedType, layout: ArrayLayout, path: string): PlacedType {
    return withEncoding(this.type(layout.elementType, layout.elementBitSize, path), array.encoding);
  }

  /** `type` with its aliases followed down to the type its bytes decode as, keeping its encoding. */
  unwrap(type: PlacedType, path: string): PlacedType {
    let current = type;
    while (current.layout?.kind === LayoutKind.alias) {
      current = this.type(current.layout.baseType, current.bitSize, path);
    }

    return current === type ? type : withEncoding(current, type.encoding);
  }

  /** The target of a `REFERENCE TO`, or the type itself when it is not one. */
  dereference(type: PlacedType, path: string): PlacedType {
    const unwrapped = this.unwrap(type, path);
    if (unwrapped.layout?.kind !== LayoutKind.pointer || !unwrapped.layout.reference) {
      return type;
    }

    return this.type(unwrapped.layout.target, undefined, path);
  }

  #walk(path: string): Walk {
    const segments = parse(path);
    const rootDepth = this.#rootDepth(segments, path);
    const rootPath = formatPath(segments.slice(0, rootDepth));
    const rootName = this.#program.symbols[rootPath] ?? "";
    let walk: Walk = { segments, type: this.type(rootName, undefined, rootPath), bitOffset: 0, union: undefined };
    walk = this.#followReference(walk, path);
    for (let depth = rootDepth; depth < segments.length; depth++) {
      const segment = segments[depth] ?? "";
      const stepPath = formatPath(segments.slice(0, depth + 1));
      const step =
        typeof segment === "string" ? this.#member(walk, segment, depth, stepPath) : this.#index(walk, segment, stepPath);
      walk = this.#followReference(step, stepPath);
    }

    return walk;
  }

  #rootDepth(segments: readonly PathSegment[], path: string): number {
    for (let depth = 1; depth <= segments.length; depth++) {
      const prefix = segments.slice(0, depth);
      if (prefix.some((segment) => typeof segment !== "string")) {
        break;
      }

      if (Object.hasOwn(this.#program.symbols, formatPath(prefix))) {
        return depth;
      }
    }

    throw new CodecError(path, "no root symbol of the layout table starts this path.");
  }

  #member(walk: Walk, name: string, depth: number, path: string): Walk {
    const holder = this.unwrap(walk.type, path);
    const layout = holder.layout;
    if (layout?.kind !== LayoutKind.struct && layout?.kind !== LayoutKind.union) {
      throw new CodecError(path, `${holder.name} has no members.`);
    }

    const member = layout.members.find((row) => row.name === name);
    if (member === undefined) {
      throw new CodecError(path, `${holder.name} has no member ${name}.`);
    }

    const union = walk.union ?? unionMark(layout, holder, depth, walk.bitOffset);
    const type = this.member(member, path);
    return { segments: walk.segments, type, bitOffset: walk.bitOffset + member.bitOffset, union };
  }

  #index(walk: Walk, indices: readonly number[], path: string): Walk {
    const holder = this.unwrap(walk.type, path);
    if (holder.layout?.kind !== LayoutKind.array) {
      throw new CodecError(path, `${holder.name} is not an array.`);
    }

    const shape = new ArrayShape(holder.layout);
    const flat = shape.flatIndex(indices, path);
    const type = this.element(holder, holder.layout, path);
    const bitOffset = walk.bitOffset + flat * holder.layout.elementBitSize;
    return { segments: walk.segments, type, bitOffset, union: walk.union };
  }

  #followReference(walk: Walk, path: string): Walk {
    const target = this.dereference(walk.type, path);
    if (target === walk.type) {
      return walk;
    }

    return { segments: walk.segments, type: target, bitOffset: 0, union: undefined };
  }
}

/** The index arithmetic of one array layout, in the PLC's own indices and row-major order. */
export class ArrayShape {
  readonly #layout: ArrayLayout;

  constructor(layout: ArrayLayout) {
    this.#layout = layout;
  }

  /** Number of elements across every dimension. */
  get count(): number {
    return this.#layout.dimensions.reduce((count, dimension) => count * dimension.length, 1);
  }

  /** Element counts per dimension, outermost first. */
  get lengths(): number[] {
    return this.#layout.dimensions.map((dimension) => dimension.length);
  }

  /** The row-major position of the element at PLC `indices`; throws a `CodecError` naming `path` when out of bounds. */
  flatIndex(indices: readonly number[], path: string): number {
    const dimensions = this.#layout.dimensions;
    if (indices.length !== dimensions.length) {
      throw new CodecError(path, `the array has ${String(dimensions.length)} dimensions, not ${String(indices.length)}.`);
    }

    let flat = 0;
    for (const [position, dimension] of dimensions.entries()) {
      const index = indices[position] ?? 0;
      const upper = dimension.lower + dimension.length - 1;
      if (index < dimension.lower || index > upper) {
        throw new CodecError(path, `index ${String(index)} is outside ${String(dimension.lower)}..${String(upper)}.`);
      }

      flat = flat * dimension.length + index - dimension.lower;
    }

    return flat;
  }

  /** The path of the element at row-major position `flat` under the array at `path`. */
  elementPath(path: string, flat: number): string {
    const indices: number[] = [];
    let rest = flat;
    for (const dimension of [...this.#layout.dimensions].reverse()) {
      indices.unshift(dimension.lower + (rest % dimension.length));
      rest = Math.floor(rest / dimension.length);
    }

    return `${path}[${indices.join(",")}]`;
  }
}

function parse(path: string): PathSegment[] {
  try {
    return parsePath(path);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CodecError(path, reason);
  }
}

/** `type` decoding its strings as `encoding`; `type` itself when there is none to carry or it has no layout. */
function withEncoding(type: PlacedType, encoding: StringEncoding | undefined): PlacedType {
  if (encoding === undefined || type.layout === undefined) {
    return type;
  }

  return { ...type, encoding };
}

function unionMark(layout: TypeLayout, holder: PlacedType, depth: number, bitOffset: number): UnionMark | undefined {
  if (layout.kind !== LayoutKind.union) {
    return undefined;
  }

  return { depth, type: holder, bitOffset };
}

/** [B] Bytes a value of `type` takes on its own path; a lone `BIT` takes one. */
function byteSize(type: PlacedType): number {
  return Math.ceil(type.bitSize / 8);
}
